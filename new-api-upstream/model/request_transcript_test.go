package model

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestRequestTranscriptStorageIsBoundedIdempotentAndExpires(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&Option{}, &RequestTranscript{}))
	require.NoError(t, db.AutoMigrate(&Option{}, &RequestTranscript{}))
	previousDB := DB
	DB = db
	previousOptionMap := common.OptionMap
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		DB = previousDB
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptionMap
		common.OptionMapRWMutex.Unlock()
	})

	require.False(t, RequestTranscriptLoggingEnabled(), "collection must be disabled unless explicitly enabled")
	require.Equal(t, DefaultRequestTranscriptRetentionDays, RequestTranscriptRetentionDays())
	require.NoError(t, SaveRequestTranscript(&RequestTranscript{
		RequestID: "request-archive-disabled", UserID: 12, Status: RequestTranscriptStatusCompleted,
		InputJSON: `[]`,
	}))
	var disabledCount int64
	require.NoError(t, DB.Model(&RequestTranscript{}).Count(&disabledCount).Error)
	require.Zero(t, disabledCount, "the storage layer must enforce the default-off switch")
	require.NoError(t, SetRequestTranscriptSettings(true, 1))
	require.True(t, RequestTranscriptLoggingEnabled())
	require.Equal(t, 1, RequestTranscriptRetentionDays())
	require.Error(t, SetRequestTranscriptSettings(true, MaxRequestTranscriptRetentionDays+1))

	createdAt := time.Now().Add(-48 * time.Hour).Unix()
	input := fmt.Sprintf(`[{"role":"user","content":"%s"}]`, strings.Repeat("x", maxRequestTranscriptInputBytes))
	first := &RequestTranscript{
		RequestID: "request-archive-1", UserID: 12, Username: "alice", ModelName: "text-model",
		CreatedAt: createdAt, Status: RequestTranscriptStatusPartial, InputJSON: input,
		OutputText:       strings.Repeat("y", maxRequestTranscriptOutputBytes+10),
		ReasoningSummary: "visible summary", PromptTokens: 11, CompletionTokens: 7, IsStream: true,
	}
	require.NoError(t, SaveRequestTranscript(first))
	assert.True(t, first.Truncated)
	assert.LessOrEqual(t, len(first.InputJSON), maxRequestTranscriptInputBytes)
	assert.LessOrEqual(t, len(first.OutputText), maxRequestTranscriptOutputBytes)

	updated := &RequestTranscript{
		RequestID: "request-archive-1", UserID: 12, Username: "alice", ModelName: "text-model",
		CreatedAt: createdAt, Status: RequestTranscriptStatusCompleted,
		InputJSON: `[{"role":"user","content":"hello"}]`, OutputText: "hello back",
		PromptTokens: 2, CompletionTokens: 3,
	}
	require.NoError(t, SaveRequestTranscript(updated))
	items, total, err := QueryRequestTranscripts(RequestTranscriptFilter{UserID: 12}, 0, 20)
	require.NoError(t, err)
	require.EqualValues(t, 1, total, "a logical request is stored once across retries/updates")
	require.Len(t, items, 1)
	assert.Equal(t, "request-archive-1", items[0].RequestID)
	assert.Equal(t, RequestTranscriptStatusCompleted, items[0].Status)

	detail, err := GetRequestTranscript("request-archive-1")
	require.NoError(t, err)
	assert.Equal(t, "hello back", detail.OutputText)
	assert.NotContains(t, fmt.Sprintf("%+v", items[0]), "hello back", "list response must not include transcript bodies")

	var streamed int
	require.NoError(t, StreamRequestTranscripts(context.Background(), RequestTranscriptFilter{ModelName: "text-model"}, func(entry *RequestTranscript) error {
		streamed++
		assert.Equal(t, "hello back", entry.OutputText)
		return nil
	}))
	require.Equal(t, 1, streamed)

	deleted, err := CleanupExpiredRequestTranscripts(time.Now())
	require.NoError(t, err)
	require.EqualValues(t, 1, deleted)
	_, err = GetRequestTranscript("request-archive-1")
	assert.ErrorIs(t, err, gorm.ErrRecordNotFound)
}
