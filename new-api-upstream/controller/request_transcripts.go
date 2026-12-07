package controller

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type requestTranscriptSettingsRequest struct {
	Enabled       *bool `json:"enabled"`
	RetentionDays *int  `json:"retention_days"`
}

type requestTranscriptMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type requestTranscriptExportRecord struct {
	RequestID        string                       `json:"request_id"`
	UserID           int                          `json:"user_id"`
	Username         string                       `json:"username"`
	Model            string                       `json:"model"`
	CreatedAt        int64                        `json:"created_at"`
	Status           string                       `json:"status"`
	Input            []requestTranscriptMessage   `json:"input"`
	Output           string                       `json:"output"`
	ReasoningSummary string                       `json:"reasoning_summary,omitempty"`
	Usage            requestTranscriptExportUsage `json:"usage"`
	IsStream         bool                         `json:"is_stream"`
	Truncated        bool                         `json:"truncated"`
}

type requestTranscriptExportUsage struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
}

func GetRequestTranscriptSettings(c *gin.Context) {
	common.ApiSuccess(c, gin.H{
		"enabled":        model.RequestTranscriptLoggingEnabled(),
		"retention_days": model.RequestTranscriptRetentionDays(),
	})
}

func UpdateRequestTranscriptSettings(c *gin.Context) {
	var request requestTranscriptSettingsRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil || request.Enabled == nil || request.RetentionDays == nil {
		common.ApiErrorT(c, "Invalid request transcript settings")
		return
	}
	if err := model.SetRequestTranscriptSettings(*request.Enabled, *request.RetentionDays); err != nil {
		common.ApiError(c, err)
		return
	}
	if _, err := model.CleanupExpiredRequestTranscripts(time.Now()); err != nil {
		common.ApiError(c, err)
		return
	}
	GetRequestTranscriptSettings(c)
}

func requestTranscriptFilterFromQuery(c *gin.Context) (model.RequestTranscriptFilter, error) {
	modelName := strings.TrimSpace(c.Query("model_name"))
	if len(modelName) > 128 {
		return model.RequestTranscriptFilter{}, errors.New("model_name is too long")
	}
	filter := model.RequestTranscriptFilter{ModelName: modelName, Status: c.Query("status")}
	if filter.Status != "" && filter.Status != model.RequestTranscriptStatusCompleted && filter.Status != model.RequestTranscriptStatusPartial && filter.Status != model.RequestTranscriptStatusError {
		return model.RequestTranscriptFilter{}, errors.New("invalid request transcript status")
	}
	if raw := c.Query("user_id"); raw != "" {
		userID, err := strconv.Atoi(raw)
		if err != nil || userID < 1 {
			return model.RequestTranscriptFilter{}, errors.New("invalid user_id")
		}
		filter.UserID = userID
	}
	if raw := c.Query("start_timestamp"); raw != "" {
		start, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || start < 1 {
			return model.RequestTranscriptFilter{}, errors.New("invalid start_timestamp")
		}
		filter.StartTimestamp = start
	}
	if raw := c.Query("end_timestamp"); raw != "" {
		end, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || end < 1 {
			return model.RequestTranscriptFilter{}, errors.New("invalid end_timestamp")
		}
		filter.EndTimestamp = end
	}
	if filter.StartTimestamp > 0 && filter.EndTimestamp > 0 && filter.EndTimestamp < filter.StartTimestamp {
		return model.RequestTranscriptFilter{}, errors.New("end_timestamp must not be earlier than start_timestamp")
	}
	return filter, nil
}

func GetRequestTranscripts(c *gin.Context) {
	filter, err := requestTranscriptFilterFromQuery(c)
	if err != nil {
		common.ApiErrorT(c, "Invalid request transcript filter")
		return
	}
	page := 1
	if raw := c.Query("page"); raw != "" {
		page, err = strconv.Atoi(raw)
		if err != nil || page < 1 {
			common.ApiErrorT(c, "Invalid page")
			return
		}
	}
	size := common.ItemsPerPage
	if raw := c.Query("size"); raw != "" {
		size, err = strconv.Atoi(raw)
		if err != nil || size < 1 {
			common.ApiErrorT(c, "Invalid page size")
			return
		}
	}
	if size > 100 {
		size = 100
	}
	maxInt := int(^uint(0) >> 1)
	if page-1 > maxInt/size {
		common.ApiErrorT(c, "Invalid page")
		return
	}
	items, total, err := model.QueryRequestTranscripts(filter, (page-1)*size, size)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"items": items, "total": total, "page": page, "size": size})
}

func GetRequestTranscript(c *gin.Context) {
	transcript, err := model.GetRequestTranscript(c.Param("request_id"))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "Request transcript not found"})
		return
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var input []model.RequestTranscriptMessage
	if err := common.Unmarshal([]byte(transcript.InputJSON), &input); err != nil {
		common.ApiError(c, fmt.Errorf("invalid archived request input: %w", err))
		return
	}
	recordManageAudit(c, "request_transcript.view", map[string]any{"request_id": transcript.RequestID})
	common.ApiSuccess(c, gin.H{
		"request_id":        transcript.RequestID,
		"user_id":           transcript.UserID,
		"username":          transcript.Username,
		"model":             transcript.ModelName,
		"created_at":        transcript.CreatedAt,
		"status":            transcript.Status,
		"input":             input,
		"output":            transcript.OutputText,
		"reasoning_summary": transcript.ReasoningSummary,
		"usage": gin.H{
			"input_tokens":  transcript.PromptTokens,
			"output_tokens": transcript.CompletionTokens,
		},
		"is_stream": transcript.IsStream,
		"truncated": transcript.Truncated,
	})
}

func ExportRequestTranscripts(c *gin.Context) {
	filter, err := requestTranscriptFilterFromQuery(c)
	if err != nil {
		common.ApiErrorT(c, "Invalid request transcript filter")
		return
	}
	c.Header("Content-Type", "application/x-ndjson; charset=utf-8")
	c.Header("Content-Disposition", `attachment; filename="request-transcripts.jsonl"`)
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)
	count := 0
	err = model.StreamRequestTranscripts(c.Request.Context(), filter, func(transcript *model.RequestTranscript) error {
		var input []requestTranscriptMessage
		if err := common.Unmarshal([]byte(transcript.InputJSON), &input); err != nil {
			return fmt.Errorf("decode archived request input: %w", err)
		}
		record := requestTranscriptExportRecord{
			RequestID:        transcript.RequestID,
			UserID:           transcript.UserID,
			Username:         transcript.Username,
			Model:            transcript.ModelName,
			CreatedAt:        transcript.CreatedAt,
			Status:           transcript.Status,
			Input:            input,
			Output:           transcript.OutputText,
			ReasoningSummary: transcript.ReasoningSummary,
			Usage: requestTranscriptExportUsage{
				InputTokens:  transcript.PromptTokens,
				OutputTokens: transcript.CompletionTokens,
			},
			IsStream:  transcript.IsStream,
			Truncated: transcript.Truncated,
		}
		line, err := common.Marshal(record)
		if err != nil {
			return err
		}
		_, err = c.Writer.Write(append(line, '\n'))
		if err == nil {
			count++
		}
		return err
	})
	recordManageAudit(c, "request_transcript.export", map[string]any{
		"count":   count,
		"success": err == nil,
		"user_id": filter.UserID,
		"model":   filter.ModelName,
	})
	if err != nil && c.Request.Context().Err() == nil {
		common.SysError(common.LogText("failed to export request transcripts: %s", err.Error()))
	}
}

func DeleteRequestTranscripts(c *gin.Context) {
	cutoff := time.Now().Add(-time.Duration(model.RequestTranscriptRetentionDays()) * 24 * time.Hour).Unix()
	if raw := c.Query("before_timestamp"); raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || parsed <= 0 || parsed > common.GetTimestamp() {
			common.ApiErrorT(c, "Invalid cleanup timestamp")
			return
		}
		cutoff = parsed
	}
	deleted, err := model.DeleteRequestTranscriptsBefore(cutoff)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "request_transcript.cleanup", map[string]any{"count": deleted, "before_timestamp": cutoff})
	common.ApiSuccess(c, gin.H{"deleted_count": deleted, "before_timestamp": cutoff})
}
