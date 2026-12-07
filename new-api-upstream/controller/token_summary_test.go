package controller

import (
	"encoding/json"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGetUserTokenSummaryUsesAuthenticatedUserAndRequestedDay(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.Log{}))
	previousLogDB := model.LOG_DB
	model.LOG_DB = db
	t.Cleanup(func() { model.LOG_DB = previousLogDB })

	now := time.Now().Unix()
	start := now - 3600
	logs := []model.Log{
		{UserId: 41, CreatedAt: start - 1, Type: model.LogTypeConsume, PromptTokens: 100, CompletionTokens: 10, Quota: 1000,
			Other: `{"input_tokens_total":105,"cache_tokens":8,"cache_write_tokens":2}`},
		{UserId: 41, CreatedAt: start, Type: model.LogTypeConsume, PromptTokens: 20, CompletionTokens: 3, Quota: 2500,
			Other: `{"input_tokens_total":22,"cache_tokens":5,"cache_creation_tokens":1}`},
		{UserId: 99, CreatedAt: now, Type: model.LogTypeConsume, PromptTokens: 999, CompletionTokens: 999},
	}
	for i := range logs {
		require.NoError(t, db.Create(&logs[i]).Error)
	}

	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest("GET", "/api/log/self/token-summary?start_timestamp="+strconv.FormatInt(start, 10)+"&end_timestamp="+strconv.FormatInt(now, 10), nil)
	context.Set("id", 41)
	context.Set("role", common.RoleCommonUser)
	GetUserTokenSummary(context)

	require.Equal(t, 200, recorder.Code)
	var response struct {
		Success bool                   `json:"success"`
		Data    model.UserTokenSummary `json:"data"`
	}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	require.True(t, response.Success)
	require.Equal(t, model.UserTokenSummary{
		TotalTokens: 140, TotalQuota: 3500, TotalInputTokens: 127, TotalOutputTokens: 13, TotalCacheTokens: 16,
		TodayInputTokens: 22, TodayOutputTokens: 3, TodayCacheTokens: 6,
	}, response.Data)
}

func TestGetUserTokenSummaryRequiresValidDateRange(t *testing.T) {
	for _, query := range []string{"", "?start_timestamp=bad&end_timestamp=10", "?start_timestamp=11&end_timestamp=10"} {
		recorder := httptest.NewRecorder()
		context, _ := gin.CreateTestContext(recorder)
		context.Request = httptest.NewRequest("GET", "/api/log/self/token-summary"+query, nil)
		context.Set("id", 41)
		GetUserTokenSummary(context)
		require.Equal(t, 200, recorder.Code)
		var response map[string]any
		require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
		require.Equal(t, false, response["success"])
	}
}
