package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupRequestTranscriptControllerDB(t *testing.T) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.RequestTranscript{}, &model.AuditLog{}))
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousMainType, previousLogType := common.MainDatabaseType(), common.LogDatabaseType()
	previousRedisEnabled, previousMemoryCacheEnabled := common.RedisEnabled, common.MemoryCacheEnabled
	previousOptions := common.OptionMap
	model.DB, model.LOG_DB = db, db
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.RedisEnabled, common.MemoryCacheEnabled = false, false
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{
		model.RequestTranscriptLoggingEnabledOption: "true",
		model.RequestTranscriptRetentionDaysOption:  "30",
	}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousMainType, previousLogType)
		common.RedisEnabled, common.MemoryCacheEnabled = previousRedisEnabled, previousMemoryCacheEnabled
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
	})
	require.NoError(t, model.SaveRequestTranscript(&model.RequestTranscript{
		RequestID: "req-archive-1", UserID: 77, Username: "alice", ModelName: "text-model",
		CreatedAt: 1_788_600_600, Status: model.RequestTranscriptStatusCompleted,
		InputJSON: `[{"role":"user","content":"question"}]`, OutputText: "answer",
		PromptTokens: 8, CompletionTokens: 5,
	}))
}

func requestTranscriptTestContext(method, path string) (*gin.Context, *httptest.ResponseRecorder) {
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(method, path, nil)
	context.Set("id", 1)
	context.Set("role", common.RoleRootUser)
	context.Set("username", "root")
	return context, recorder
}

func TestRequestTranscriptListDetailAndExportContract(t *testing.T) {
	gin.SetMode(gin.TestMode)
	setupRequestTranscriptControllerDB(t)

	listContext, listResponse := requestTranscriptTestContext(http.MethodGet, "/api/request-transcripts?page=1&size=20")
	GetRequestTranscripts(listContext)
	var listBody map[string]any
	require.NoError(t, common.Unmarshal(listResponse.Body.Bytes(), &listBody))
	require.Equal(t, true, listBody["success"])
	listData := listBody["data"].(map[string]any)
	assert.EqualValues(t, 1, listData["total"])
	listItem := listData["items"].([]any)[0].(map[string]any)
	assert.NotContains(t, listItem, "input")
	assert.NotContains(t, listItem, "output")
	assert.NotContains(t, listItem, "input_json")

	detailContext, detailResponse := requestTranscriptTestContext(http.MethodGet, "/api/request-transcripts/req-archive-1")
	detailContext.Params = gin.Params{{Key: "request_id", Value: "req-archive-1"}}
	GetRequestTranscript(detailContext)
	var detailBody map[string]any
	require.NoError(t, common.Unmarshal(detailResponse.Body.Bytes(), &detailBody))
	require.Equal(t, true, detailBody["success"])
	detail := detailBody["data"].(map[string]any)
	assert.Equal(t, "answer", detail["output"])
	assert.Equal(t, "question", detail["input"].([]any)[0].(map[string]any)["content"])

	exportContext, exportResponse := requestTranscriptTestContext(http.MethodGet, "/api/request-transcripts/export")
	ExportRequestTranscripts(exportContext)
	assert.Equal(t, "application/x-ndjson; charset=utf-8", exportResponse.Header().Get("Content-Type"))
	assert.Contains(t, exportResponse.Header().Get("Content-Disposition"), ".jsonl")
	lines := strings.Split(strings.TrimSpace(exportResponse.Body.String()), "\n")
	require.Len(t, lines, 1)
	var exported map[string]any
	require.NoError(t, common.UnmarshalJsonStr(lines[0], &exported))
	assert.Equal(t, "req-archive-1", exported["request_id"])
	assert.Equal(t, "answer", exported["output"])
	assert.NotContains(t, exported, "success", "JSONL export must not append an API status line")
	var auditEntries []model.AuditLog
	require.NoError(t, model.LOG_DB.Find(&auditEntries).Error)
	require.Len(t, auditEntries, 2, "viewing and exporting archived content should be auditable")
	for _, entry := range auditEntries {
		assert.NotContains(t, entry.Content, "question")
		assert.NotContains(t, entry.Content, "answer")
	}
}
