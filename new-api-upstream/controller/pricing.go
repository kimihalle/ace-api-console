package controller

import (
	"maps"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

func filterPricingByUsableGroups(pricing []model.Pricing, usableGroup map[string]string) []model.Pricing {
	if len(pricing) == 0 {
		return pricing
	}
	if len(usableGroup) == 0 {
		return []model.Pricing{}
	}

	filtered := make([]model.Pricing, 0, len(pricing))
	for _, item := range pricing {
		if common.StringsContains(item.EnableGroup, "all") {
			filtered = append(filtered, item)
			continue
		}
		for _, group := range item.EnableGroup {
			if _, ok := usableGroup[group]; ok {
				filtered = append(filtered, item)
				break
			}
		}
	}
	return filtered
}

func GetPricing(c *gin.Context) {
	pricing := model.GetPricing()
	userId, exists := c.Get("id")
	usableGroup := map[string]string{}
	groupRatio := map[string]float64{}
	maps.Copy(groupRatio, ratio_setting.GetGroupRatioCopy())
	var group string
	if exists {
		user, err := model.GetUserCache(userId.(int))
		if err == nil {
			group = user.Group
			for g := range groupRatio {
				ratio, ok := ratio_setting.GetGroupGroupRatio(group, g)
				if ok {
					groupRatio[g] = ratio
				}
			}
		}
	}

	usableGroup = service.GetUserUsableGroups(group)
	pricing = filterPricingByUsableGroups(pricing, usableGroup)
	promotionSettings, promotionErr := model.GetPromotionSettings()
	if promotionErr != nil {
		common.SysLog(common.LogText("failed to read promotion settings for pricing response: %s", promotionErr.Error()))
	}
	giftGroups := make([]string, 0)
	giftOnlyGroups := make([]string, 0)
	if promotionErr == nil && promotionSettings.Enabled {
		configuredGroups, giftOnlyErr := model.GetPromotionGiftOnlyGroups()
		if giftOnlyErr != nil {
			common.SysLog(common.LogText("failed to read gift-only groups for pricing response: %s", giftOnlyErr.Error()))
		} else {
			giftOnlyGroups = configuredGroups
		}
	}
	if promotionErr == nil && promotionSettings.Enabled && exists {
		giftSummary, giftErr := model.GetGiftQuotaSummary(userId.(int))
		if giftErr != nil {
			common.SysLog(common.LogText("failed to read gift wallet for pricing response: %s", giftErr.Error()))
		} else {
			for _, groupName := range model.GetGroupDisplayOrder(usableGroup) {
				if groupName == "auto" {
					continue
				}
				for _, eligibleGroup := range giftSummary.EligibleGroups {
					if groupName == eligibleGroup {
						giftGroups = append(giftGroups, groupName)
						break
					}
				}
			}
		}
	}
	// check groupRatio contains usableGroup
	for group := range ratio_setting.GetGroupRatioCopy() {
		if _, ok := usableGroup[group]; !ok {
			delete(groupRatio, group)
		}
	}

	c.JSON(200, gin.H{
		"success":             true,
		"data":                pricing,
		"vendors":             model.GetVendors(),
		"group_ratio":         groupRatio,
		"usable_group":        usableGroup,
		"group_display_order": model.GetGroupDisplayOrder(usableGroup),
		"supported_endpoint":  model.GetSupportedEndpointMap(),
		"auto_groups":         service.GetUserAutoGroup(group),
		"promotion_enabled":   promotionErr == nil && promotionSettings.Enabled,
		"gift_groups":         giftGroups,
		"gift_only_groups":    giftOnlyGroups,
		"trial_tab_name":      promotionSettings.TrialTabName,
		"paid_tab_name":       promotionSettings.PaidTabName,
		"promo_icon_enabled":  promotionErr == nil && promotionSettings.Enabled && promotionSettings.PromoIconEnabled,
		"promo_icon_url":      promotionSettings.PromoIconURL,
		"pricing_version":     "a42d372ccf0b5dd13ecf71203521f9d2",
	})
}

func ResetModelRatio(c *gin.Context) {
	defaultStr := ratio_setting.DefaultModelRatio2JSONString()
	err := model.UpdateOption("ModelRatio", defaultStr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	err = ratio_setting.UpdateModelRatioByJSONString(defaultStr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccessT(c, "Model ratios reset", nil)
}
