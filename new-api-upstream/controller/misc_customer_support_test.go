package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestGetStatusPublishesOnlyConfiguredCustomerSupportContacts(t *testing.T) {
	previousOptions := common.OptionMap
	common.OptionMap = map[string]string{
		"customer_support_qq":       " 10001 ",
		"customer_support_wechat":   "",
		"customer_support_telegram": "@helpdesk",
		"SMTPAccount":               "private@example.test",
	}
	t.Cleanup(func() { common.OptionMap = previousOptions })

	response := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(response)
	context.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)

	GetStatus(context)

	var payload struct {
		Success bool `json:"success"`
		Data    struct {
			CustomerSupport map[string]string `json:"customer_support"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
	require.True(t, payload.Success)
	require.Equal(t, map[string]string{
		"qq":       "10001",
		"telegram": "@helpdesk",
	}, payload.Data.CustomerSupport)
}
