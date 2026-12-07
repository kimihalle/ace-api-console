package model

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	RequestTranscriptLoggingEnabledOption = "RequestTranscriptLoggingEnabled"
	RequestTranscriptRetentionDaysOption  = "RequestTranscriptRetentionDays"
	DefaultRequestTranscriptRetentionDays = 30
	MaxRequestTranscriptRetentionDays     = 365
	maxRequestTranscriptInputBytes        = 48 * 1024
	maxRequestTranscriptOutputBytes       = 48 * 1024
	maxRequestTranscriptReasoningBytes    = 16 * 1024
)

const (
	RequestTranscriptStatusCompleted = "completed"
	RequestTranscriptStatusPartial   = "partial"
	RequestTranscriptStatusError     = "error"
)

// RequestTranscript stores only the text messages and text actually exposed to
// the caller. It intentionally lives in the primary database rather than the
// usage-log database, which may be ClickHouse.
type RequestTranscript struct {
	ID               uint   `json:"-" gorm:"primaryKey"`
	RequestID        string `json:"-" gorm:"type:varchar(64);uniqueIndex:idx_request_transcripts_request_id"`
	UserID           int    `json:"-" gorm:"index:idx_request_transcripts_user_created,priority:1"`
	Username         string `json:"-" gorm:"type:varchar(64)"`
	ModelName        string `json:"-" gorm:"type:varchar(128);index:idx_request_transcripts_model_created,priority:1"`
	CreatedAt        int64  `json:"-" gorm:"index:idx_request_transcripts_user_created,priority:2;index:idx_request_transcripts_model_created,priority:2;index"`
	Status           string `json:"-" gorm:"type:varchar(16);index"`
	InputJSON        string `json:"-" gorm:"type:text"`
	OutputText       string `json:"-" gorm:"type:text"`
	ReasoningSummary string `json:"-" gorm:"type:text"`
	PromptTokens     int    `json:"-" gorm:"default:0"`
	CompletionTokens int    `json:"-" gorm:"default:0"`
	IsStream         bool   `json:"-"`
	Truncated        bool   `json:"-"`
}

// RequestTranscriptMessage is the intentionally narrow archive input shape:
// role plus plain text content, excluding attachments and arbitrary request
// metadata.
type RequestTranscriptMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type RequestTranscriptFilter struct {
	UserID         int
	ModelName      string
	Status         string
	StartTimestamp int64
	EndTimestamp   int64
}

// RequestTranscriptSummary excludes all transcript content. List endpoints
// should use this type so a page of metadata cannot accidentally expose prompts.
type RequestTranscriptSummary struct {
	RequestID        string `json:"request_id"`
	UserID           int    `json:"user_id"`
	Username         string `json:"username"`
	ModelName        string `json:"model"`
	CreatedAt        int64  `json:"created_at"`
	Status           string `json:"status"`
	PromptTokens     int    `json:"prompt_tokens"`
	CompletionTokens int    `json:"completion_tokens"`
	IsStream         bool   `json:"is_stream"`
	Truncated        bool   `json:"truncated"`
}

var errInvalidRequestTranscript = errors.New("invalid request transcript")

func RequestTranscriptLoggingEnabled() bool {
	common.OptionMapRWMutex.RLock()
	value, ok := common.OptionMap[RequestTranscriptLoggingEnabledOption]
	common.OptionMapRWMutex.RUnlock()
	if !ok {
		return false
	}
	enabled, err := strconv.ParseBool(value)
	return err == nil && enabled
}

func RequestTranscriptRetentionDays() int {
	common.OptionMapRWMutex.RLock()
	value, ok := common.OptionMap[RequestTranscriptRetentionDaysOption]
	common.OptionMapRWMutex.RUnlock()
	if !ok {
		return DefaultRequestTranscriptRetentionDays
	}
	days, err := strconv.Atoi(value)
	if err != nil || days < 1 || days > MaxRequestTranscriptRetentionDays {
		return DefaultRequestTranscriptRetentionDays
	}
	return days
}

func SetRequestTranscriptSettings(enabled bool, retentionDays int) error {
	if retentionDays < 1 || retentionDays > MaxRequestTranscriptRetentionDays {
		return fmt.Errorf("%s must be between 1 and %d", RequestTranscriptRetentionDaysOption, MaxRequestTranscriptRetentionDays)
	}
	return UpdateOptionsBulk(map[string]string{
		RequestTranscriptLoggingEnabledOption: strconv.FormatBool(enabled),
		RequestTranscriptRetentionDaysOption:  strconv.Itoa(retentionDays),
	})
}

func validateRequestTranscriptOption(key, value string) error {
	switch key {
	case RequestTranscriptLoggingEnabledOption:
		if _, err := strconv.ParseBool(value); err != nil {
			return fmt.Errorf("%s must be a boolean", key)
		}
	case RequestTranscriptRetentionDaysOption:
		days, err := strconv.Atoi(value)
		if err != nil || days < 1 || days > MaxRequestTranscriptRetentionDays {
			return fmt.Errorf("%s must be between 1 and %d", key, MaxRequestTranscriptRetentionDays)
		}
	}
	return nil
}

func validRequestTranscriptStatus(status string) bool {
	return status == RequestTranscriptStatusCompleted || status == RequestTranscriptStatusPartial || status == RequestTranscriptStatusError
}

func truncateTranscriptText(value string, maxBytes int) (string, bool) {
	value = strings.ToValidUTF8(value, "\uFFFD")
	if len(value) <= maxBytes {
		return value, false
	}
	end := maxBytes
	for end > 0 && !utf8.ValidString(value[:end]) {
		end--
	}
	return value[:end], true
}

func boundRequestTranscriptInput(value string) (string, bool, error) {
	var messages []RequestTranscriptMessage
	if err := common.Unmarshal([]byte(value), &messages); err != nil || messages == nil {
		return "", false, errInvalidRequestTranscript
	}
	encoded, err := common.Marshal(messages)
	if err != nil {
		return "", false, errInvalidRequestTranscript
	}
	if len(encoded) <= maxRequestTranscriptInputBytes {
		return string(encoded), false, nil
	}

	truncated := false
	for len(encoded) > maxRequestTranscriptInputBytes && len(messages) > 0 {
		excess := len(encoded) - maxRequestTranscriptInputBytes
		last := len(messages) - 1
		content := messages[last].Content
		if content != "" {
			keep := max(0, len(content)-excess)
			messages[last].Content, _ = truncateTranscriptText(content, keep)
		} else {
			messages = messages[1:]
		}
		truncated = true
		encoded, err = common.Marshal(messages)
		if err != nil {
			return "", false, errInvalidRequestTranscript
		}
	}
	return string(encoded), truncated, nil
}

// SaveRequestTranscript persists one final record per logical request. The
// unique request_id makes provider retries idempotent; callers should invoke
// this once when the request completes or fails, retaining any partial output.
func SaveRequestTranscript(transcript *RequestTranscript) error {
	if transcript == nil || transcript.RequestID == "" || len(transcript.RequestID) > 64 || transcript.UserID <= 0 || !validRequestTranscriptStatus(transcript.Status) {
		return errInvalidRequestTranscript
	}
	if !RequestTranscriptLoggingEnabled() {
		return nil
	}
	if DB == nil {
		return errors.New("primary database unavailable")
	}
	input, inputTruncated, err := boundRequestTranscriptInput(transcript.InputJSON)
	if err != nil {
		return err
	}
	transcript.InputJSON = input
	transcript.Truncated = transcript.Truncated || inputTruncated
	transcript.OutputText, inputTruncated = truncateTranscriptText(transcript.OutputText, maxRequestTranscriptOutputBytes)
	transcript.Truncated = transcript.Truncated || inputTruncated
	transcript.ReasoningSummary, inputTruncated = truncateTranscriptText(transcript.ReasoningSummary, maxRequestTranscriptReasoningBytes)
	transcript.Truncated = transcript.Truncated || inputTruncated
	if transcript.CreatedAt <= 0 {
		transcript.CreatedAt = common.GetTimestamp()
	}

	return DB.Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "request_id"}},
		DoUpdates: clause.AssignmentColumns([]string{
			"user_id", "username", "model_name", "created_at", "status", "input_json", "output_text",
			"reasoning_summary", "prompt_tokens", "completion_tokens", "is_stream", "truncated",
		}),
	}).Create(transcript).Error
}

func applyRequestTranscriptFilter(query *gorm.DB, filter RequestTranscriptFilter) *gorm.DB {
	if filter.UserID > 0 {
		query = query.Where("user_id = ?", filter.UserID)
	}
	if filter.ModelName != "" {
		query = query.Where("model_name = ?", filter.ModelName)
	}
	if filter.Status != "" && validRequestTranscriptStatus(filter.Status) {
		query = query.Where("status = ?", filter.Status)
	}
	if filter.StartTimestamp > 0 {
		query = query.Where("created_at >= ?", filter.StartTimestamp)
	}
	if filter.EndTimestamp > 0 {
		query = query.Where("created_at <= ?", filter.EndTimestamp)
	}
	return query
}

func validateRequestTranscriptFilter(filter RequestTranscriptFilter) error {
	if filter.Status != "" && !validRequestTranscriptStatus(filter.Status) {
		return errors.New("invalid request transcript status filter")
	}
	if filter.StartTimestamp > 0 && filter.EndTimestamp > 0 && filter.StartTimestamp > filter.EndTimestamp {
		return errors.New("request transcript start timestamp must not exceed end timestamp")
	}
	return nil
}

func QueryRequestTranscripts(filter RequestTranscriptFilter, startIdx, limit int) ([]*RequestTranscriptSummary, int64, error) {
	if DB == nil {
		return nil, 0, errors.New("primary database unavailable")
	}
	if err := validateRequestTranscriptFilter(filter); err != nil {
		return nil, 0, err
	}
	if startIdx < 0 {
		startIdx = 0
	}
	if limit < 1 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}
	query := applyRequestTranscriptFilter(DB.Model(&RequestTranscript{}), filter)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	items := make([]*RequestTranscriptSummary, 0)
	err := query.Select("request_id, user_id, username, model_name, created_at, status, prompt_tokens, completion_tokens, is_stream, truncated").
		Order("created_at desc, id desc").Limit(limit).Offset(startIdx).Find(&items).Error
	return items, total, err
}

// StreamRequestTranscripts walks matching records in one ordered DB cursor,
// avoiding a full in-memory result set when exporting JSONL.
func StreamRequestTranscripts(ctx context.Context, filter RequestTranscriptFilter, callback func(*RequestTranscript) error) error {
	if DB == nil {
		return errors.New("primary database unavailable")
	}
	if callback == nil {
		return errors.New("transcript callback is required")
	}
	if err := validateRequestTranscriptFilter(filter); err != nil {
		return err
	}
	rows, err := applyRequestTranscriptFilter(DB.WithContext(ctx).Model(&RequestTranscript{}), filter).
		Order("created_at asc, id asc").Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var transcript RequestTranscript
		if err := DB.ScanRows(rows, &transcript); err != nil {
			return err
		}
		if err := callback(&transcript); err != nil {
			return err
		}
	}
	return rows.Err()
}

func GetRequestTranscript(requestID string) (*RequestTranscript, error) {
	if DB == nil {
		return nil, errors.New("primary database unavailable")
	}
	if requestID == "" || len(requestID) > 64 {
		return nil, errInvalidRequestTranscript
	}
	var transcript RequestTranscript
	err := DB.Where("request_id = ?", requestID).First(&transcript).Error
	return &transcript, err
}

func DeleteRequestTranscriptsBefore(cutoff int64) (int64, error) {
	if DB == nil {
		return 0, errors.New("primary database unavailable")
	}
	if cutoff <= 0 {
		return 0, errors.New("transcript cleanup cutoff must be positive")
	}
	result := DB.Where("created_at < ?", cutoff).Delete(&RequestTranscript{})
	return result.RowsAffected, result.Error
}

func CleanupExpiredRequestTranscripts(now time.Time) (int64, error) {
	cutoff := now.Add(-time.Duration(RequestTranscriptRetentionDays()) * 24 * time.Hour).Unix()
	return DeleteRequestTranscriptsBefore(cutoff)
}
