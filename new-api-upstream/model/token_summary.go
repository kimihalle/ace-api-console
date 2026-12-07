package model

import (
	"database/sql"
	"encoding/json"
	"math"
	"strconv"

	"gorm.io/gorm"
)

// UserTokenSummary aggregates token usage without returning or materializing
// the user's usage-log contents. Cached tokens are reported separately; they
// are already part of the input count and must not be added to TotalTokens.
type UserTokenSummary struct {
	TotalTokens       int64 `json:"total_tokens"`
	TotalQuota        int64 `json:"total_quota"`
	TotalInputTokens  int64 `json:"total_input_tokens"`
	TotalOutputTokens int64 `json:"total_output_tokens"`
	TotalCacheTokens  int64 `json:"total_cache_tokens"`
	TodayInputTokens  int64 `json:"today_input_tokens"`
	TodayOutputTokens int64 `json:"today_output_tokens"`
	TodayCacheTokens  int64 `json:"today_cache_tokens"`
}

// GetUserTokenSummary reads only token counters and the normalized Other JSON
// for this user's successful consumption logs. Rows are streamed so memory use
// is independent of the user's history size. The date interval is inclusive.
func GetUserTokenSummary(userID int, startTimestamp int64, endTimestamp int64) (UserTokenSummary, error) {
	var summary UserTokenSummary
	if userID <= 0 || startTimestamp <= 0 || endTimestamp < startTimestamp {
		return summary, gorm.ErrInvalidData
	}

	query := LOG_DB.Table("logs").
		Select("created_at, prompt_tokens, completion_tokens, quota, other").
		Where("user_id = ?", userID).
		Where("type = ?", LogTypeConsume)
	query = excludeInternalTestLogs(query)

	rows, err := query.Rows()
	if err != nil {
		return summary, err
	}
	defer rows.Close()

	for rows.Next() {
		var createdAt int64
		var promptTokens, completionTokens int64
		var quota int64
		var otherJSON sql.NullString
		if err := rows.Scan(&createdAt, &promptTokens, &completionTokens, &quota, &otherJSON); err != nil {
			return summary, err
		}

		inputTokens, cacheTokens := tokenSummaryFromOther(otherJSON.String, promptTokens)
		summary.TotalInputTokens += inputTokens
		summary.TotalOutputTokens += completionTokens
		summary.TotalCacheTokens += cacheTokens
		summary.TotalQuota += quota
		if createdAt >= startTimestamp && createdAt <= endTimestamp {
			summary.TodayInputTokens += inputTokens
			summary.TodayOutputTokens += completionTokens
			summary.TodayCacheTokens += cacheTokens
		}
	}
	if err := rows.Err(); err != nil {
		return summary, err
	}
	summary.TotalTokens = summary.TotalInputTokens + summary.TotalOutputTokens
	return summary, nil
}

func tokenSummaryFromOther(raw string, promptTokens int64) (inputTokens int64, cacheTokens int64) {
	inputTokens = promptTokens
	var other map[string]json.RawMessage
	if raw == "" || json.Unmarshal([]byte(raw), &other) != nil || other == nil {
		return inputTokens, 0
	}
	if value, ok := nonNegativeTokenCount(other["input_tokens_total"]); ok {
		inputTokens = value
	}
	cacheRead, _ := nonNegativeTokenCount(other["cache_tokens"])
	cacheWrite, hasCacheWrite := nonNegativeTokenCount(other["cache_write_tokens"])
	if !hasCacheWrite {
		write5m, _ := nonNegativeTokenCount(other["cache_creation_tokens_5m"])
		write1h, _ := nonNegativeTokenCount(other["cache_creation_tokens_1h"])
		cacheWrite = write5m + write1h
		if cacheWrite == 0 {
			cacheWrite, _ = nonNegativeTokenCount(other["cache_creation_tokens"])
		}
	}
	return inputTokens, cacheRead + cacheWrite
}

// nonNegativeTokenCount follows the usage UI's number coercion while rejecting
// negative, non-integral, and non-finite counters.
func nonNegativeTokenCount(raw json.RawMessage) (int64, bool) {
	if len(raw) == 0 || string(raw) == "null" {
		return 0, false
	}
	var integer int64
	if err := json.Unmarshal(raw, &integer); err == nil {
		return integer, integer >= 0
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil {
		integer, err = strconv.ParseInt(text, 10, 64)
		return integer, err == nil && integer >= 0
	}
	var number float64
	if err := json.Unmarshal(raw, &number); err != nil || number < 0 || number > math.MaxInt64 || math.Trunc(number) != number {
		return 0, false
	}
	return int64(number), true
}
