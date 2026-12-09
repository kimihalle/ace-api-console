package model

import (
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type PromotionSettings struct {
	Id               int    `json:"id" gorm:"primaryKey"`
	Enabled          bool   `json:"enabled"`
	DefaultTierID    int    `json:"default_tier_id"`
	TrialTabName     string `json:"trial_tab_name" gorm:"type:varchar(32)"`
	PaidTabName      string `json:"paid_tab_name" gorm:"type:varchar(32)"`
	PromoIconEnabled bool   `json:"promo_icon_enabled"`
	PromoIconURL     string `json:"promo_icon_url" gorm:"type:varchar(512)"`
	UpdatedAt        int64  `json:"updated_at"`
}

type PromotionTier struct {
	Id               int    `json:"id"`
	Name             string `json:"name" gorm:"type:varchar(32);uniqueIndex"`
	Enabled          bool   `json:"enabled"`
	SignupGiftQuota  int    `json:"signup_gift_quota" gorm:"type:bigint"`
	InviterGiftQuota int    `json:"inviter_gift_quota" gorm:"type:bigint"`
	GiftValidityDays int    `json:"gift_validity_days"`
	AllowedGroups    string `json:"allowed_groups" gorm:"type:text"`
	CreatedAt        int64  `json:"created_at"`
	UpdatedAt        int64  `json:"updated_at"`
}

func (tier PromotionTier) GroupList() ([]string, error) {
	groups := make([]string, 0)
	if tier.AllowedGroups == "" {
		return groups, nil
	}
	if err := common.UnmarshalJsonStr(tier.AllowedGroups, &groups); err != nil {
		return nil, err
	}
	return groups, nil
}

type ReferralTopUpReward struct {
	Id          int    `json:"id"`
	InviteeID   int    `json:"invitee_id" gorm:"uniqueIndex"`
	InviterID   int    `json:"inviter_id" gorm:"index"`
	TradeNo     string `json:"trade_no" gorm:"type:varchar(191);uniqueIndex"`
	RewardQuota int    `json:"reward_quota" gorm:"type:bigint"`
	CreatedAt   int64  `json:"created_at"`
}

var (
	ErrInviteCodeInvalid  = errors.New("invitation code is invalid")
	ErrInviteCodeDisabled = errors.New("invitation code is disabled")
)

func defaultPromotionSettings() PromotionSettings {
	return PromotionSettings{Id: 1, TrialTabName: "新人测试", PaidTabName: "正常消费"}
}

func promotionSettings(tx *gorm.DB) (PromotionSettings, error) {
	settings := defaultPromotionSettings()
	err := tx.First(&settings, 1).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return defaultPromotionSettings(), nil
	}
	if err != nil {
		return PromotionSettings{}, err
	}
	if settings.TrialTabName == "" {
		settings.TrialTabName = "新人测试"
	}
	if settings.PaidTabName == "" {
		settings.PaidTabName = "正常消费"
	}
	return settings, nil
}

func GetPromotionSettings() (PromotionSettings, error) {
	return promotionSettings(DB)
}

// migrateLegacyAffTierOverrides preserves existing per-user tier assignments
// that differ from the configured default. Legacy rows matching the current
// default are treated as inherited because old data did not record whether
// that value was explicitly selected or copied at registration time.
func migrateLegacyAffTierOverrides(tx *gorm.DB) error {
	return tx.Transaction(func(tx *gorm.DB) error {
		settings, err := promotionSettings(tx)
		if err != nil {
			return err
		}
		return tx.Model(&User{}).
			Where("aff_tier_id > ? AND aff_tier_id <> ?", 0, settings.DefaultTierID).
			Update("aff_tier_override", true).Error
	})
}

func validateDefaultPromotionTier(active bool, tier *PromotionTier) error {
	if !tier.Enabled {
		return common.NewMessage("The default promotion tier must exist and be enabled")
	}
	if active && common.QuotaForNewUser > 0 {
		groups, err := tier.GroupList()
		if err == nil {
			for _, group := range groups {
				if strings.TrimSpace(group) != "" {
					return nil
				}
			}
		}
		return common.NewMessage("The default tier must define groups for the new-user gift")
	}
	return nil
}

func SavePromotionSettings(settings PromotionSettings) error {
	if settings.DefaultTierID <= 0 {
		return common.NewMessage("The default promotion tier must exist and be enabled")
	}
	settings.Id = 1
	settings.UpdatedAt = common.GetTimestamp()
	return DB.Transaction(func(tx *gorm.DB) error {
		var tier PromotionTier
		// Serialize activation with edits to the selected tier.
		if err := lockForUpdate(tx).First(&tier, settings.DefaultTierID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return common.NewMessage("The default promotion tier must exist and be enabled")
			}
			return err
		}
		if err := validateDefaultPromotionTier(settings.Enabled, &tier); err != nil {
			return err
		}
		return tx.Save(&settings).Error
	})
}

func GetPromotionTiers() ([]PromotionTier, error) {
	var tiers []PromotionTier
	err := DB.Order("id asc").Find(&tiers).Error
	return tiers, err
}

// GetPromotionGiftOnlyGroups returns the configured gift-eligible groups that
// should be hidden from paid-balance selection. The list is global so a group
// stays out of the paid tab even for an account that has not received a gift
// grant yet; actual gift usage remains restricted by each user's grant groups.
func GetPromotionGiftOnlyGroups() ([]string, error) {
	settings, err := GetPromotionSettings()
	if err != nil {
		return nil, err
	}
	if !settings.Enabled {
		return []string{}, nil
	}

	tiers, err := GetPromotionTiers()
	if err != nil {
		return nil, err
	}
	groups := make([]string, 0)
	seen := make(map[string]struct{})
	for _, tier := range tiers {
		if !tier.Enabled {
			continue
		}
		allowedGroups, err := tier.GroupList()
		if err != nil {
			return nil, fmt.Errorf("decode promotion tier %d groups: %w", tier.Id, err)
		}
		for _, group := range allowedGroups {
			group = strings.TrimSpace(group)
			if group == "" {
				continue
			}
			if _, exists := seen[group]; exists {
				continue
			}
			seen[group] = struct{}{}
			groups = append(groups, group)
		}
	}
	return groups, nil
}

func GetPromotionTier(id int) (*PromotionTier, error) {
	if id <= 0 {
		return nil, gorm.ErrRecordNotFound
	}
	var tier PromotionTier
	if err := DB.First(&tier, id).Error; err != nil {
		return nil, err
	}
	return &tier, nil
}

func SavePromotionTier(tier *PromotionTier) error {
	if tier == nil {
		return errors.New("promotion tier is required")
	}
	tier.Name = strings.TrimSpace(tier.Name)
	tier.UpdatedAt = common.GetTimestamp()
	if tier.Id == 0 {
		tier.CreatedAt = tier.UpdatedAt
		return DB.Create(tier).Error
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var stored PromotionTier
		if err := lockForUpdate(tx).Select("id", "created_at").First(&stored, tier.Id).Error; err != nil {
			return err
		}
		settings, err := promotionSettings(tx)
		if err != nil {
			return err
		}
		if settings.Enabled && settings.DefaultTierID == tier.Id {
			if err := validateDefaultPromotionTier(true, tier); err != nil {
				return err
			}
		}
		tier.CreatedAt = stored.CreatedAt
		return tx.Save(tier).Error
	})
}

func DeletePromotionTier(id int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		settings, err := promotionSettings(tx)
		if err != nil {
			return err
		}
		if settings.DefaultTierID == id {
			return common.NewMessage("The current default tier cannot be deleted. Select another enabled tier and save settings first.")
		}
		var assigned int64
		if err := tx.Model(&User{}).Where("(aff_tier_override = ? AND aff_tier_id = ?) OR inviter_tier_id = ?", true, id, id).Count(&assigned).Error; err != nil {
			return err
		}
		if assigned > 0 {
			return common.NewMessage("This tier is assigned to invitation codes or referrals and cannot be deleted.")
		}
		return tx.Delete(&PromotionTier{}, id).Error
	})
}

func GetInviterByAffCode(code string) (*User, *PromotionTier, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, nil, ErrInviteCodeInvalid
	}
	var inviter User
	if err := DB.Where("aff_code = ?", code).First(&inviter).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, ErrInviteCodeInvalid
		}
		return nil, nil, err
	}
	if !inviter.AffCodeEnabled || inviter.Status != common.UserStatusEnabled {
		return nil, nil, ErrInviteCodeDisabled
	}
	settings, err := GetPromotionSettings()
	if err != nil {
		return nil, nil, err
	}
	tier, err := effectiveUserPromotionTier(DB, &inviter, settings)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return &inviter, nil, nil
		}
		return nil, nil, err
	}
	if tier == nil {
		return &inviter, nil, nil
	}
	if !tier.Enabled {
		return nil, nil, ErrInviteCodeDisabled
	}
	return &inviter, tier, nil
}

func UpdateManagedInviteCode(userID int, code string, tierID int, enabled bool) error {
	if userID <= 0 {
		return errors.New("invalid user id")
	}
	code = strings.TrimSpace(code)
	return DB.Transaction(func(tx *gorm.DB) error {
		var user User
		if err := lockForUpdate(tx).First(&user, userID).Error; err != nil {
			return err
		}
		if tierID > 0 {
			var tier PromotionTier
			if err := tx.First(&tier, tierID).Error; err != nil {
				return err
			}
		}
		updates := map[string]any{
			"aff_tier_id":       tierID,
			"aff_tier_override": tierID > 0,
			"aff_code_enabled":  enabled,
		}
		// Metadata edits may echo a legacy code. Validate only replacements,
		// using the same URL-safe characters accepted by the registration page.
		if code != "" && code != user.AffCode {
			if len(code) > 32 {
				return common.NewMessage("Invitation code cannot exceed 32 characters")
			}
			for _, c := range code {
				if !(c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '_' || c == '-') {
					return common.NewMessage("Invitation code may contain only letters, numbers, underscores, and hyphens")
				}
			}
			updates["aff_code"] = code
		}
		return tx.Model(&User{}).Where("id = ?", userID).Updates(updates).Error
	})
}

type ManagedInviteCode struct {
	UserID   int    `json:"user_id"`
	Username string `json:"username"`
	Code     string `json:"code"`
	TierID   int    `json:"tier_id"`
	Enabled  bool   `json:"enabled"`
}

// effectiveUserPromotionTier resolves the current tier for an account. Users
// without an explicit per-user override always follow the global default.
func effectiveUserPromotionTier(tx *gorm.DB, user *User, settings PromotionSettings) (*PromotionTier, error) {
	tierID := settings.DefaultTierID
	if user != nil && user.AffTierOverride && user.AffTierID > 0 {
		tierID = user.AffTierID
	}
	return effectivePromotionTier(tx, tierID, settings)
}

// GetPromotionDisplayGroups returns the groups the user should be able to
// browse in the trial catalog. Browsing is intentionally independent of
// whether the user currently has spendable gift quota; this does not grant
// quota or authorize a request.
func GetPromotionDisplayGroups(userID int) ([]string, error) {
	settings, err := GetPromotionSettings()
	if err != nil {
		return nil, err
	}
	if !settings.Enabled {
		return []string{}, nil
	}

	var tier *PromotionTier
	if userID > 0 {
		var user User
		if err := DB.Select("id", "aff_tier_id", "aff_tier_override").First(&user, userID).Error; err != nil {
			return nil, err
		}
		tier, err = effectiveUserPromotionTier(DB, &user, settings)
	} else {
		tier, err = effectivePromotionTier(DB, settings.DefaultTierID, settings)
	}
	if err != nil {
		return nil, err
	}
	if tier == nil || !tier.Enabled {
		return []string{}, nil
	}
	return tier.GroupList()
}

// ReferralRegistration intentionally exposes only masked account identifiers.
// Internal user IDs are used for joins but are not returned to the inviter.
type ReferralRegistration struct {
	Username      string `json:"username"`
	Email         string `json:"email"`
	CreatedAt     int64  `json:"created_at"`
	Rewarded      bool   `json:"rewarded"`
	RewardQuota   int    `json:"reward_quota"`
	RewardCreated int64  `json:"reward_created_at"`
}

func maskReferralIdentifier(value string) string {
	value = strings.TrimSpace(value)
	runes := []rune(value)
	if len(runes) == 0 {
		return ""
	}
	if len(runes) == 1 {
		return "*"
	}
	if len(runes) == 2 {
		return string(runes[0]) + "*"
	}
	if len(runes) <= 4 {
		return string(runes[0]) + strings.Repeat("*", len(runes)-2) + string(runes[len(runes)-1])
	}
	return string(runes[:2]) + "****" + string(runes[len(runes)-2:])
}

func maskReferralEmail(email string) string {
	parts := strings.SplitN(strings.TrimSpace(email), "@", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return ""
	}
	domainLabels := strings.Split(parts[1], ".")
	maskedDomain := maskReferralIdentifier(parts[1])
	if len(domainLabels) > 1 {
		domainName := strings.Join(domainLabels[:len(domainLabels)-1], ".")
		maskedDomain = maskReferralIdentifier(domainName) + "." + domainLabels[len(domainLabels)-1]
	}
	return maskReferralIdentifier(parts[0]) + "@" + maskedDomain
}

// GetReferralRegistrations returns only invitees belonging to the authenticated inviter.
// PII is masked in the model layer so raw email/username never crosses the API boundary.
func GetReferralRegistrations(inviterID, start, limit int) ([]ReferralRegistration, int64, error) {
	if inviterID <= 0 || start < 0 {
		return nil, 0, errors.New("invalid referral query")
	}
	if limit <= 0 {
		limit = 10
	}
	if limit > 100 {
		limit = 100
	}
	query := DB.Model(&User{}).Where("inviter_id = ?", inviterID)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	type inviteeRow struct {
		ID        int
		Username  string
		Email     string
		CreatedAt int64
	}
	users := make([]inviteeRow, 0)
	if err := query.Select("id", "username", "email", "created_at").Order("created_at desc, id desc").Offset(start).Limit(limit).Find(&users).Error; err != nil {
		return nil, 0, err
	}
	if len(users) == 0 {
		return []ReferralRegistration{}, total, nil
	}
	ids := make([]int, 0, len(users))
	for _, user := range users {
		ids = append(ids, user.ID)
	}
	rewards := make(map[int]ReferralTopUpReward, len(ids))
	var recorded []ReferralTopUpReward
	if err := DB.Select("invitee_id", "reward_quota", "created_at").Where("inviter_id = ? AND invitee_id IN ? AND reward_quota > 0", inviterID, ids).Find(&recorded).Error; err != nil {
		return nil, 0, err
	}
	for _, reward := range recorded {
		rewards[reward.InviteeID] = reward
	}
	items := make([]ReferralRegistration, 0, len(users))
	for _, user := range users {
		item := ReferralRegistration{
			Username:  maskReferralIdentifier(user.Username),
			Email:     maskReferralEmail(user.Email),
			CreatedAt: user.CreatedAt,
		}
		if reward, ok := rewards[user.ID]; ok {
			item.Rewarded = true
			item.RewardQuota = reward.RewardQuota
			item.RewardCreated = reward.CreatedAt
		}
		items = append(items, item)
	}
	return items, total, nil
}

func GetManagedInviteCodes(keyword string, start, limit int) ([]ManagedInviteCode, int64, error) {
	query := DB.Model(&User{}).Where("aff_code <> ''")
	if keyword != "" {
		pattern := "%" + strings.ReplaceAll(strings.ReplaceAll(keyword, "!", "!!"), "%", "!%") + "%"
		pattern = strings.ReplaceAll(pattern, "_", "!_")
		query = query.Where("username LIKE ? ESCAPE '!' OR aff_code LIKE ? ESCAPE '!'", pattern, pattern)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var users []User
	if err := query.Select("id", "username", "aff_code", "aff_tier_id", "aff_tier_override", "aff_code_enabled").Order("id desc").Offset(start).Limit(limit).Find(&users).Error; err != nil {
		return nil, 0, err
	}
	items := make([]ManagedInviteCode, 0, len(users))
	for _, user := range users {
		tierID := 0
		if user.AffTierOverride {
			tierID = user.AffTierID
		}
		items = append(items, ManagedInviteCode{UserID: user.Id, Username: user.Username, Code: user.AffCode, TierID: tierID, Enabled: user.AffCodeEnabled})
	}
	return items, total, nil
}

func effectivePromotionTier(tx *gorm.DB, tierID int, settings PromotionSettings) (*PromotionTier, error) {
	if tierID <= 0 {
		tierID = settings.DefaultTierID
	}
	if tierID <= 0 {
		return nil, nil
	}
	var tier PromotionTier
	if err := tx.First(&tier, tierID).Error; err != nil {
		return nil, err
	}
	return &tier, nil
}

func promotionGiftExpiry(now int64, days int) int64 {
	if days <= 0 {
		return 0
	}
	return now + int64(days)*24*60*60
}

func createRegistrationGift(tx *gorm.DB, userID, quota int, tier *PromotionTier, source string) error {
	if quota <= 0 || tier == nil || !tier.Enabled {
		return nil
	}
	groups, err := tier.GroupList()
	if err != nil {
		return err
	}
	return CreateGiftQuotaGrant(tx, userID, quota, groups, promotionGiftExpiry(common.GetTimestamp(), tier.GiftValidityDays), source, strconv.Itoa(userID))
}

func applyRegistrationGiftGrants(tx *gorm.DB, user *User, inviterID int, settings PromotionSettings) error {
	defaultTier, err := effectivePromotionTier(tx, settings.DefaultTierID, settings)
	if err != nil {
		return err
	}
	if quota := common.QuotaForNewUser; quota > 0 {
		if defaultTier == nil || len(strings.TrimSpace(defaultTier.AllowedGroups)) == 0 {
			return errors.New("default promotion tier must define allowed groups for the new-user gift")
		}
		if err := createRegistrationGift(tx, user.Id, quota, defaultTier, "new_user_bonus"); err != nil {
			return err
		}
		if defaultTier.Enabled {
			user.registrationAwards.newUser = quota
		}
	}
	if inviterID <= 0 {
		return nil
	}
	var inviter User
	if err := lockForUpdate(tx).Select("id", "status", "aff_tier_id", "aff_tier_override", "aff_code_enabled").First(&inviter, inviterID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrInviteCodeInvalid
		}
		return err
	}
	if !inviter.AffCodeEnabled || inviter.Status != common.UserStatusEnabled || inviter.Id == user.Id {
		return ErrInviteCodeDisabled
	}
	var tier *PromotionTier
	if user.InviterTierID > 0 {
		tier, err = effectivePromotionTier(tx, user.InviterTierID, settings)
	} else {
		tier, err = effectiveUserPromotionTier(tx, &inviter, settings)
	}
	if err != nil {
		return err
	}
	if tier == nil || !tier.Enabled {
		return nil
	}
	user.InviterTierID = tier.Id
	if err := tx.Model(user).Update("inviter_tier_id", tier.Id).Error; err != nil {
		return err
	}
	if err := createRegistrationGift(tx, user.Id, tier.SignupGiftQuota, tier, "invite_signup"); err != nil {
		return err
	}
	user.registrationAwards.invitee = tier.SignupGiftQuota
	return nil
}

func ApplyFirstPaidTopUpReferralReward(tx *gorm.DB, topUp *TopUp) error {
	if tx == nil || topUp == nil || topUp.UserId <= 0 || topUp.TradeNo == "" {
		return errors.New("invalid referral top-up reward context")
	}
	settings, err := promotionSettings(tx)
	if err != nil || !settings.Enabled {
		return err
	}
	var invitee User
	if err := lockForUpdate(tx).Select("id", "inviter_id", "inviter_tier_id").First(&invitee, topUp.UserId).Error; err != nil {
		return err
	}
	if invitee.InviterId <= 0 {
		return nil
	}
	var existing ReferralTopUpReward
	err = tx.Where("invitee_id = ?", invitee.Id).First(&existing).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	reward := ReferralTopUpReward{
		InviteeID: invitee.Id,
		InviterID: invitee.InviterId,
		TradeNo:   topUp.TradeNo,
		CreatedAt: common.GetTimestamp(),
	}
	// A code toggle only affects new registrations. A suspended or deleted
	// owner cannot earn new credits, but the invitee's paid order must settle.
	var inviter User
	err = lockForUpdate(tx).Select("id", "status").First(&inviter, invitee.InviterId).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if errors.Is(err, gorm.ErrRecordNotFound) || inviter.Status != common.UserStatusEnabled || inviter.Id == invitee.Id {
		return tx.Create(&reward).Error
	}
	tier, err := effectivePromotionTier(tx, invitee.InviterTierID, settings)
	if err != nil {
		return err
	}
	if tier != nil && tier.Enabled {
		reward.RewardQuota = tier.InviterGiftQuota
		if reward.RewardQuota > 0 {
			groups, err := tier.GroupList()
			if err != nil {
				return err
			}
			if len(groups) == 0 {
				return errors.New("promotion tier requires allowed groups for referral rewards")
			}
			err = CreateGiftQuotaGrant(tx, invitee.InviterId, reward.RewardQuota, groups, promotionGiftExpiry(reward.CreatedAt, tier.GiftValidityDays), "referral_first_topup", strconv.Itoa(invitee.Id))
			if err != nil {
				return err
			}
		}
	}
	if err := tx.Create(&reward).Error; err != nil {
		return err
	}
	return nil
}

func ValidatePromotionTier(tier PromotionTier, knownGroups map[string]float64) error {
	tier.Name = strings.TrimSpace(tier.Name)
	if tier.Name == "" || len(tier.Name) > 32 {
		return errors.New("promotion tier name must be between 1 and 32 characters")
	}
	if tier.SignupGiftQuota < 0 || tier.SignupGiftQuota > common.MaxWalletQuota || tier.InviterGiftQuota < 0 || tier.InviterGiftQuota > common.MaxWalletQuota {
		return errors.New("promotion gift quota is out of range")
	}
	if tier.GiftValidityDays < 0 || tier.GiftValidityDays > 3650 {
		return errors.New("gift validity must be between 0 and 3650 days")
	}
	groups, err := tier.GroupList()
	if err != nil {
		return fmt.Errorf("invalid allowed groups: %w", err)
	}
	if (tier.SignupGiftQuota > 0 || tier.InviterGiftQuota > 0) && len(groups) == 0 {
		return errors.New("promotion tier with gifts must have at least one allowed group")
	}
	seen := make(map[string]struct{}, len(groups))
	for _, group := range groups {
		if _, ok := knownGroups[group]; !ok || group == "" || group == "auto" {
			return fmt.Errorf("unknown gift-eligible group %q", group)
		}
		if _, ok := seen[group]; ok {
			return errors.New("allowed groups must be unique")
		}
		seen[group] = struct{}{}
	}
	return nil
}
