package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func requestAffCode(t *testing.T, userID int) string {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/user/self/aff", nil)
	ctx.Set("id", userID)
	GetAffCode(ctx)

	require.Equal(t, http.StatusOK, recorder.Code)
	var response struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
		Data    string `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
	require.True(t, response.Success, response.Message)
	return response.Data
}

func TestGetAffCodeCreatesFourCharacterCodesAndKeepsExistingCodes(t *testing.T) {
	db := setupManageUserTestDB(t)

	newUser := model.User{Username: "aff-endpoint-new"}
	require.NoError(t, db.Create(&newUser).Error)
	generated := requestAffCode(t, newUser.Id)
	require.Len(t, generated, 4)
	require.Equal(t, generated, requestAffCode(t, newUser.Id))

	legacyUser := model.User{Username: "aff-endpoint-legacy", AffCode: "LONG-LEGACY-CODE"}
	require.NoError(t, db.Create(&legacyUser).Error)
	require.Equal(t, "LONG-LEGACY-CODE", requestAffCode(t, legacyUser.Id))

	var stored model.User
	require.NoError(t, db.Select("id", "aff_code").First(&stored, legacyUser.Id).Error)
	require.Equal(t, "LONG-LEGACY-CODE", stored.AffCode)
}
