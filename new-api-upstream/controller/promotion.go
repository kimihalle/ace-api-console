package controller

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type promotionSettingsRequest struct {
	Enabled          bool    `json:"enabled"`
	DefaultTierID    int     `json:"default_tier_id"`
	TrialTabName     string  `json:"trial_tab_name"`
	PaidTabName      string  `json:"paid_tab_name"`
	PromoIconEnabled *bool   `json:"promo_icon_enabled"`
	PromoIconURL     *string `json:"promo_icon_url"`
}

type promotionTierRequest struct {
	Name             string   `json:"name"`
	Enabled          bool     `json:"enabled"`
	SignupGiftQuota  int      `json:"signup_gift_quota"`
	InviterGiftQuota int      `json:"inviter_gift_quota"`
	GiftValidityDays int      `json:"gift_validity_days"`
	AllowedGroups    []string `json:"allowed_groups"`
}

type managedInviteCodeRequest struct {
	Code    string `json:"code"`
	TierID  int    `json:"tier_id"`
	Enabled bool   `json:"enabled"`
}

func GetPromotionAdminData(c *gin.Context) {
	settings, err := model.GetPromotionSettings()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	tiers, err := model.GetPromotionTiers()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{
		"settings":     settings,
		"tiers":        tiers,
		"group_ratios": ratio_setting.GetGroupRatioCopy(),
	})
}

func UpdatePromotionSettings(c *gin.Context) {
	var req promotionSettingsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	req.TrialTabName = strings.TrimSpace(req.TrialTabName)
	req.PaidTabName = strings.TrimSpace(req.PaidTabName)
	settings, err := model.GetPromotionSettings()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	promoIconEnabled := settings.PromoIconEnabled
	promoIconURL := settings.PromoIconURL
	if req.PromoIconEnabled != nil {
		promoIconEnabled = *req.PromoIconEnabled
	}
	if req.PromoIconURL != nil {
		promoIconURL = strings.TrimSpace(*req.PromoIconURL)
	}
	if len(req.TrialTabName) == 0 || len(req.TrialTabName) > 32 || len(req.PaidTabName) == 0 || len(req.PaidTabName) > 32 {
		common.ApiErrorT(c, "Promotion tab names must be between 1 and 32 characters")
		return
	}
	if req.DefaultTierID <= 0 {
		common.ApiErrorT(c, "Select a default promotion tier")
		return
	}
	if promoIconURL != "" && !siteLogoExists(promoIconURL) {
		common.ApiErrorT(c, "Upload a valid invitation gift icon")
		return
	}
	if promoIconEnabled && promoIconURL == "" {
		common.ApiErrorT(c, "Upload an invitation gift icon before enabling it")
		return
	}
	if req.Enabled && !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiErrorT(c, "Payment, redemption, subscription, and invitation reward features are disabled. The administrator must confirm compliance terms before enabling them.")
		return
	}
	if err := model.SavePromotionSettings(model.PromotionSettings{
		Enabled:          req.Enabled,
		DefaultTierID:    req.DefaultTierID,
		TrialTabName:     req.TrialTabName,
		PaidTabName:      req.PaidTabName,
		PromoIconEnabled: promoIconEnabled,
		PromoIconURL:     promoIconURL,
	}); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func CreatePromotionTier(c *gin.Context) {
	var req promotionTierRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	createOrUpdatePromotionTier(c, 0, req)
}

func UpdatePromotionTier(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorT(c, "Invalid promotion tier ID")
		return
	}
	var req promotionTierRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	createOrUpdatePromotionTier(c, id, req)
}

func createOrUpdatePromotionTier(c *gin.Context, id int, req promotionTierRequest) {
	groups := make([]string, 0, len(req.AllowedGroups))
	for _, group := range req.AllowedGroups {
		group = strings.TrimSpace(group)
		if group != "" {
			groups = append(groups, group)
		}
	}
	encodedGroups, err := common.Marshal(groups)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	tier := model.PromotionTier{
		Id:               id,
		Name:             strings.TrimSpace(req.Name),
		Enabled:          req.Enabled,
		SignupGiftQuota:  req.SignupGiftQuota,
		InviterGiftQuota: req.InviterGiftQuota,
		GiftValidityDays: req.GiftValidityDays,
		AllowedGroups:    string(encodedGroups),
	}
	if err := model.ValidatePromotionTier(tier, ratio_setting.GetGroupRatioCopy()); err != nil {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage(err.Error()))
		return
	}
	if err := model.SavePromotionTier(&tier); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, tier)
}

func DeletePromotionTier(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorT(c, "Invalid promotion tier ID")
		return
	}
	if err := model.DeletePromotionTier(id); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func GetManagedInviteCodes(c *gin.Context) {
	page := common.GetPageQuery(c)
	items, total, err := model.GetManagedInviteCodes(c.Query("keyword"), page.GetStartIdx(), page.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	page.SetTotal(int(total))
	page.SetItems(items)
	common.ApiSuccess(c, page)
}

func UpdateManagedInviteCode(c *gin.Context) {
	userID, err := strconv.Atoi(c.Param("user_id"))
	if err != nil || userID <= 0 {
		common.ApiErrorT(c, "Invalid user ID")
		return
	}
	var req managedInviteCodeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if err := model.UpdateManagedInviteCode(userID, req.Code, req.TierID, req.Enabled); err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			common.ApiErrorStatus(c, http.StatusNotFound, common.NewMessage("User or promotion tier not found"))
			return
		}
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func GetGiftWallet(c *gin.Context) {
	summary, err := model.GetGiftQuotaSummary(c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, summary)
}

func GetSelfPromotion(c *gin.Context) {
	user, err := model.GetUserById(c.GetInt("id"), false)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	settings, err := model.GetPromotionSettings()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	tierID := settings.DefaultTierID
	if user.AffTierOverride && user.AffTierID > 0 {
		tierID = user.AffTierID
	}
	var tier *model.PromotionTier
	if tierID > 0 {
		tier, _ = model.GetPromotionTier(tierID)
	}
	var referredCount int64
	if err := model.DB.Model(&model.User{}).Where("inviter_id = ?", user.Id).Count(&referredCount).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	var rewards struct{ Recipients, Total int64 }
	if err := model.DB.Model(&model.ReferralTopUpReward{}).Where("inviter_id = ? AND reward_quota > 0", user.Id).
		Select("COUNT(*) AS recipients, COALESCE(SUM(reward_quota), 0) AS total").Scan(&rewards).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	data := gin.H{
		"enabled":        settings.Enabled,
		"code_enabled":   user.AffCodeEnabled,
		"code":           user.AffCode,
		"tier_id":        tierID,
		"tier_override":  user.AffTierOverride,
		"tier_name":      "",
		"referred_count": referredCount,
		"rewarded_count": rewards.Recipients,
		"reward_quota":   min(rewards.Total, int64(common.MaxWalletQuota)),
	}
	if tier != nil {
		data["tier_name"] = tier.Name
		data["signup_gift_quota"] = tier.SignupGiftQuota
		data["inviter_gift_quota"] = tier.InviterGiftQuota
	}
	common.ApiSuccess(c, data)
}

func GetSelfPromotionReferrals(c *gin.Context) {
	page := common.GetPageQuery(c)
	if page.Page < 1 || page.PageSize < 1 || page.Page-1 > int(^uint(0)>>1)/page.PageSize {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
		return
	}
	items, total, err := model.GetReferralRegistrations(c.GetInt("id"), page.GetStartIdx(), page.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	page.SetTotal(int(total))
	page.SetItems(items)
	common.ApiSuccess(c, page)
}
