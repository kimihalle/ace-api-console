package model

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGetUserTokenSummarySeparatesAllTimeAndRequestedDay(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&Log{}))
	previous := LOG_DB
	LOG_DB = db
	t.Cleanup(func() { LOG_DB = previous })

	logs := []Log{
		{UserId: 7, CreatedAt: 899, Type: LogTypeConsume, PromptTokens: 99, CompletionTokens: 10, Quota: 10,
			Other: `{"input_tokens_total":100,"cache_tokens":12,"cache_write_tokens":5}`},
		{UserId: 7, CreatedAt: 900, Type: LogTypeConsume, PromptTokens: 20, CompletionTokens: 2, Quota: 20,
			Other: `{"input_tokens_total":"25","cache_tokens":4,"cache_creation_tokens_5m":1,"cache_creation_tokens_1h":2}`},
		{UserId: 7, CreatedAt: 1100, Type: LogTypeConsume, PromptTokens: 10, CompletionTokens: 1, Quota: 30},
		{UserId: 7, CreatedAt: 1101, Type: LogTypeConsume, PromptTokens: 13, CompletionTokens: 2, Quota: 40,
			Other: `{"cache_tokens":5,"cache_creation_tokens":4}`},
		// Other users, non-consumption rows, and internal model checks never
		// contribute to the customer's dashboard summary.
		{UserId: 8, CreatedAt: 950, Type: LogTypeConsume, PromptTokens: 777, CompletionTokens: 777},
		{UserId: 7, CreatedAt: 960, Type: LogTypeError, PromptTokens: 500, CompletionTokens: 500},
		{UserId: 7, CreatedAt: 970, Type: LogTypeConsume, TokenId: 0, TokenName: "Model test", PromptTokens: 900, CompletionTokens: 900},
	}
	for i := range logs {
		require.NoError(t, db.Create(&logs[i]).Error)
	}

	got, err := GetUserTokenSummary(7, 900, 1100)
	require.NoError(t, err)
	require.Equal(t, UserTokenSummary{
		TotalTokens: 163, TotalQuota: 100, TotalInputTokens: 148, TotalOutputTokens: 15, TotalCacheTokens: 33,
		TodayInputTokens: 35, TodayOutputTokens: 3, TodayCacheTokens: 7,
	}, got)
}

func TestGetUserTokenSummaryValidatesUserAndInclusiveRange(t *testing.T) {
	_, err := GetUserTokenSummary(0, 100, 100)
	require.Error(t, err)
	_, err = GetUserTokenSummary(7, 101, 100)
	require.Error(t, err)
}

func TestTokenSummaryFromOtherMatchesUsageLogCacheRules(t *testing.T) {
	tests := []struct {
		name   string
		other  string
		prompt int64
		input  int64
		cache  int64
	}{
		{name: "input and combined cache write", other: `{"input_tokens_total":18,"cache_tokens":4,"cache_write_tokens":3}`, prompt: 20, input: 18, cache: 7},
		{name: "split writes fallback", other: `{"cache_tokens":2,"cache_creation_tokens_5m":5,"cache_creation_tokens_1h":6}`, prompt: 20, input: 20, cache: 13},
		{name: "legacy write fallback", other: `{"cache_creation_tokens":8}`, prompt: 20, input: 20, cache: 8},
		{name: "malformed metadata falls back to prompt", other: `{`, prompt: 20, input: 20, cache: 0},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			input, cache := tokenSummaryFromOther(test.other, test.prompt)
			require.Equal(t, test.input, input)
			require.Equal(t, test.cache, cache)
		})
	}
}
