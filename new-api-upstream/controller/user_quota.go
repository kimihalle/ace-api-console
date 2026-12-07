package controller

import (
	"errors"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func manageUserQuota(c *gin.Context, req ManageRequest) {
	balanceType := req.BalanceType
	if balanceType == "" {
		balanceType = "quota"
	}
	action := "generic"
	params := model.AuditFields{
		"target_user_id":  req.Id,
		"mode":            req.Mode,
		"requested_quota": req.Value,
	}
	if req.BalanceType != "" {
		params["balance_type"] = balanceType
	}
	if balanceType == "gift" {
		params["groups"] = req.Groups
	}
	if balanceType == "quota" || balanceType == "gift" {
		prefix := "user.quota_"
		if balanceType == "gift" {
			prefix = "user.gift_quota_"
		}
		switch req.Mode {
		case "add":
			action = prefix + "add"
		case "subtract":
			action = prefix + "subtract"
		case "override":
			action = prefix + "override"
		default:
			params["action"] = "add_quota"
			params["method"] = c.Request.Method
			params["route"] = c.FullPath()
		}
	} else {
		params["action"] = "add_quota"
		params["method"] = c.Request.Method
		params["route"] = c.FullPath()
	}
	success := false
	defer func() {
		content := auditContentEN(action, params)
		if !success {
			// Failed requests have no committed balance changes to render.
			content = "Failed user quota adjustment"
			if balanceType == "gift" {
				content = "Failed user gift quota adjustment"
			}
		}
		model.RecordOperationAuditLog(c.GetInt("id"), c.GetInt("role"), content, c.ClientIP(), action, params,
			auditOperatorInfo(c), &model.AuditRequestInfo{
				Method: c.Request.Method, Route: c.FullPath(), Status: c.Writer.Status(), Success: success,
			}, c)
		markAuditLogged(c)
	}()

	if balanceType != "quota" && balanceType != "gift" {
		params["failure_reason"] = "invalid_balance_type"
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	var (
		username string
		before   int
		after    int
		err      error
	)
	if balanceType == "gift" {
		var adjustment *model.UserGiftQuotaAdjustment
		adjustment, err = model.AdjustUserGiftQuota(req.Id, c.GetInt("role"), req.Mode, req.Value, req.Groups)
		if err == nil {
			username, before, after = adjustment.Username, adjustment.Before, adjustment.After
		}
	} else {
		var adjustment *model.UserQuotaAdjustment
		adjustment, err = model.AdjustUserQuota(req.Id, c.GetInt("role"), req.Mode, req.Value)
		if err == nil {
			username, before, after = adjustment.Username, adjustment.Before, adjustment.After
		}
	}
	if err != nil {
		switch {
		case errors.Is(err, model.ErrInvalidUserQuotaAdjustment), errors.Is(err, model.ErrInvalidUserGiftQuotaAdjustment):
			params["failure_reason"] = "invalid_parameters"
			if (req.Mode == "add" || req.Mode == "subtract") && req.Value <= 0 {
				common.ApiErrorT(c, "Quota change amount cannot be zero")
			} else {
				common.ApiErrorT(c, "Invalid parameters")
			}
		case errors.Is(err, model.ErrUserQuotaPermission):
			params["failure_reason"] = "permission_denied"
			common.ApiErrorT(c, "No permission to update users of same or higher permission level")
		case errors.Is(err, model.ErrInsufficientUserGiftQuota):
			params["failure_reason"] = "insufficient_gift_quota"
			common.ApiErrorT(c, "Insufficient gift balance")
		case errors.Is(err, model.ErrInvalidUserGiftQuotaGroups):
			params["failure_reason"] = "invalid_gift_groups"
			common.ApiErrorT(c, "Invalid gift balance groups")
		case errors.Is(err, gorm.ErrRecordNotFound):
			params["failure_reason"] = "target_not_found"
			common.ApiErrorT(c, "User does not exist")
		case errors.Is(err, model.ErrWalletQuotaLimitExceeded):
			params["failure_reason"] = "quota_limit_exceeded"
			common.ApiError(c, err)
		default:
			params["failure_reason"] = "database_error"
			common.ApiError(c, err)
		}
		return
	}

	params["target_username"] = username
	params["from"] = before
	params["to"] = after
	if req.Mode != "override" {
		params["quota"] = req.Value
	}
	success = true
	if balanceType == "quota" {
		operation := model.AuditOperation{Action: action, Params: params}
		model.RecordLogWithAdminInfo(req.Id, model.LogTypeTopup,
			auditContentEN(action, params), auditOperatorInfo(c), &operation, c)
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}
