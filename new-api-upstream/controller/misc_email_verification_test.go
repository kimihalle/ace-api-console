package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestSendEmailVerificationRejectsWhenFeatureIsDisabled(t *testing.T) {
	old := common.EmailVerificationEnabled
	common.EmailVerificationEnabled = false
	t.Cleanup(func() { common.EmailVerificationEnabled = old })

	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/verification", SendEmailVerification)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/verification?email=test@example.test", nil))
	require.Equal(t, http.StatusForbidden, recorder.Code)
	require.Contains(t, recorder.Body.String(), "Email verification is disabled")
}
