package controller

import (
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// GetUserTokenSummary returns only token aggregates for the authenticated user.
// The requested interval is used for the current-day breakdown; account totals
// remain all-time.
func GetUserTokenSummary(c *gin.Context) {
	startTimestamp, startErr := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, endErr := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	if startErr != nil || endErr != nil || startTimestamp <= 0 || endTimestamp < startTimestamp {
		common.ApiErrorMsg(c, "invalid token summary time range")
		return
	}
	if c.GetInt("role") < common.RoleAdminUser {
		if _, err := limitLogTimeRange(startTimestamp, endTimestamp); err != nil {
			common.ApiError(c, err)
			return
		}
	}

	summary, err := model.GetUserTokenSummary(c.GetInt("id"), startTimestamp, endTimestamp)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, summary)
}
