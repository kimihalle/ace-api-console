package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestPromotionDefaultTierConfiguration(t *testing.T) {
	truncateTables(t)
	originalQuota := common.QuotaForNewUser
	t.Cleanup(func() { common.QuotaForNewUser = originalQuota })
	common.QuotaForNewUser = 100

	tier := PromotionTier{Name: "default", Enabled: true, AllowedGroups: "[]"}
	require.NoError(t, SavePromotionTier(&tier))
	settings := PromotionSettings{Enabled: true, DefaultTierID: tier.Id}
	for _, groups := range []string{"[]", "", "null", `["  "]`, "bad-json"} {
		tier.AllowedGroups = groups
		// Simulate stored legacy data, not a live API or registration.
		require.NoError(t, DB.Model(&tier).Update("allowed_groups", groups).Error)
		require.EqualError(t, SavePromotionSettings(settings), "The default tier must define groups for the new-user gift")
		stored, err := GetPromotionSettings()
		require.NoError(t, err)
		require.False(t, stored.Enabled)
	}

	tier.AllowedGroups = `["trial"]`
	require.NoError(t, SavePromotionTier(&tier))
	settings.PromoIconEnabled = true
	settings.PromoIconURL = "/api/site-logo/example.png"
	require.NoError(t, SavePromotionSettings(settings))
	storedWithIcon, err := GetPromotionSettings()
	require.NoError(t, err)
	require.True(t, storedWithIcon.PromoIconEnabled)
	require.Equal(t, settings.PromoIconURL, storedWithIcon.PromoIconURL)
	update := tier
	update.AllowedGroups = "[]"
	require.EqualError(t, SavePromotionTier(&update), "The default tier must define groups for the new-user gift")
	update = tier
	update.Enabled = false
	require.EqualError(t, SavePromotionTier(&update), "The default promotion tier must exist and be enabled")
	stored, err := GetPromotionTier(tier.Id)
	require.NoError(t, err)
	require.Equal(t, tier.AllowedGroups, stored.AllowedGroups)
	require.True(t, stored.Enabled)

	other := PromotionTier{Name: "other", Enabled: true, AllowedGroups: "[]"}
	require.NoError(t, SavePromotionTier(&other))
	useOther := settings
	useOther.DefaultTierID = other.Id
	require.EqualError(t, SavePromotionSettings(useOther), "The default tier must define groups for the new-user gift")
	current, err := GetPromotionSettings()
	require.NoError(t, err)
	require.Equal(t, tier.Id, current.DefaultTierID)

	// A disabled promotion or a zero signup quota requires no groups.
	settings.Enabled = false
	require.NoError(t, SavePromotionSettings(settings))
	tier.AllowedGroups = "[]"
	require.NoError(t, SavePromotionTier(&tier))
	common.QuotaForNewUser = 0
	settings.Enabled = true
	require.NoError(t, SavePromotionSettings(settings))
}

func TestPromotionDefaultTierAppliesToAllUncustomizedInviteCodes(t *testing.T) {
	truncateTables(t)
	firstDefault := PromotionTier{Name: "first-default", Enabled: true, AllowedGroups: `["trial"]`}
	secondDefault := PromotionTier{Name: "second-default", Enabled: true, AllowedGroups: `["paid"]`}
	custom := PromotionTier{Name: "custom", Enabled: true, AllowedGroups: `["custom"]`}
	for _, tier := range []*PromotionTier{&firstDefault, &secondDefault, &custom} {
		require.NoError(t, SavePromotionTier(tier))
	}
	require.NoError(t, SavePromotionSettings(PromotionSettings{DefaultTierID: firstDefault.Id}))

	// This user's positive tier ID is a legacy registration-time default copy.
	inherited := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", inherited.Id).Updates(map[string]any{
		"aff_tier_id": firstDefault.Id, "aff_tier_override": false,
	}).Error)
	manual := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", manual.Id).Updates(map[string]any{
		"aff_tier_id": custom.Id, "aff_tier_override": true,
	}).Error)

	settings, err := GetPromotionSettings()
	require.NoError(t, err)
	settings.DefaultTierID = secondDefault.Id
	require.NoError(t, SavePromotionSettings(settings))

	_, inheritedTier, err := GetInviterByAffCode(inherited.AffCode)
	require.NoError(t, err)
	require.NotNil(t, inheritedTier)
	require.Equal(t, secondDefault.Id, inheritedTier.Id)
	_, manualTier, err := GetInviterByAffCode(manual.AffCode)
	require.NoError(t, err)
	require.NotNil(t, manualTier)
	require.Equal(t, custom.Id, manualTier.Id)

	managed, _, err := GetManagedInviteCodes("", 0, 100)
	require.NoError(t, err)
	managedTierIDs := make(map[int]int, len(managed))
	for _, item := range managed {
		managedTierIDs[item.UserID] = item.TierID
	}
	require.Zero(t, managedTierIDs[inherited.Id], "inherited users are represented by tier 0 in admin data")
	require.Equal(t, custom.Id, managedTierIDs[manual.Id])

	// Selecting a concrete tier creates an exception; selecting "Use default"
	// clears the exception and follows the latest default again.
	require.NoError(t, UpdateManagedInviteCode(inherited.Id, inherited.AffCode, custom.Id, true))
	_, inheritedTier, err = GetInviterByAffCode(inherited.AffCode)
	require.NoError(t, err)
	require.NotNil(t, inheritedTier)
	require.Equal(t, custom.Id, inheritedTier.Id)
	require.NoError(t, UpdateManagedInviteCode(inherited.Id, inherited.AffCode, 0, true))
	_, inheritedTier, err = GetInviterByAffCode(inherited.AffCode)
	require.NoError(t, err)
	require.NotNil(t, inheritedTier)
	require.Equal(t, secondDefault.Id, inheritedTier.Id)
}

func TestPromotionDisplayGroupsUseEffectiveTierWithoutGiftGrant(t *testing.T) {
	truncateTables(t)
	defaultTier := PromotionTier{Name: "display-default", Enabled: true, AllowedGroups: `["trial-default"]`}
	customTier := PromotionTier{Name: "display-custom", Enabled: true, AllowedGroups: `["trial-custom"]`}
	require.NoError(t, SavePromotionTier(&defaultTier))
	require.NoError(t, SavePromotionTier(&customTier))
	require.NoError(t, SavePromotionSettings(PromotionSettings{Enabled: true, DefaultTierID: defaultTier.Id}))

	inherited := createReserveTestUser(t, 0)
	custom := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", custom.Id).Updates(map[string]any{
		"aff_tier_id": customTier.Id, "aff_tier_override": true,
	}).Error)

	groups, err := GetPromotionDisplayGroups(inherited.Id)
	require.NoError(t, err)
	require.Equal(t, []string{"trial-default"}, groups)
	groups, err = GetPromotionDisplayGroups(custom.Id)
	require.NoError(t, err)
	require.Equal(t, []string{"trial-custom"}, groups)
	groups, err = GetPromotionDisplayGroups(0)
	require.NoError(t, err)
	require.Equal(t, []string{"trial-default"}, groups)

	// Inherited users follow a changed global default; manual overrides stay put.
	require.NoError(t, SavePromotionSettings(PromotionSettings{Enabled: true, DefaultTierID: customTier.Id}))
	groups, err = GetPromotionDisplayGroups(inherited.Id)
	require.NoError(t, err)
	require.Equal(t, []string{"trial-custom"}, groups)
	groups, err = GetPromotionDisplayGroups(custom.Id)
	require.NoError(t, err)
	require.Equal(t, []string{"trial-custom"}, groups)

	settings, err := GetPromotionSettings()
	require.NoError(t, err)
	settings.Enabled = false
	require.NoError(t, SavePromotionSettings(settings))
	groups, err = GetPromotionDisplayGroups(inherited.Id)
	require.NoError(t, err)
	require.Empty(t, groups)
}

func TestLegacyPromotionTierBackfillPreservesNonDefaultAssignments(t *testing.T) {
	truncateTables(t)
	defaultTier := PromotionTier{Name: "migration-default", Enabled: true, AllowedGroups: `[]`}
	customTier := PromotionTier{Name: "migration-custom", Enabled: true, AllowedGroups: `[]`}
	require.NoError(t, SavePromotionTier(&defaultTier))
	require.NoError(t, SavePromotionTier(&customTier))
	require.NoError(t, SavePromotionSettings(PromotionSettings{DefaultTierID: defaultTier.Id}))

	defaultUser := createReserveTestUser(t, 0)
	customUser := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", defaultUser.Id).Update("aff_tier_id", defaultTier.Id).Error)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", customUser.Id).Update("aff_tier_id", customTier.Id).Error)
	require.NoError(t, migrateLegacyAffTierOverrides(DB))

	var migratedDefault, migratedCustom User
	require.NoError(t, DB.First(&migratedDefault, defaultUser.Id).Error)
	require.NoError(t, DB.First(&migratedCustom, customUser.Id).Error)
	require.False(t, migratedDefault.AffTierOverride)
	require.True(t, migratedCustom.AffTierOverride)
}

func TestNewPromotedUserInheritsCurrentDefaultTier(t *testing.T) {
	truncateTables(t)
	originalQuota := common.QuotaForNewUser
	common.QuotaForNewUser = 0
	t.Cleanup(func() { common.QuotaForNewUser = originalQuota })
	tier := PromotionTier{Name: "registration-default", Enabled: true, AllowedGroups: `[]`}
	require.NoError(t, SavePromotionTier(&tier))
	require.NoError(t, SavePromotionSettings(PromotionSettings{Enabled: true, DefaultTierID: tier.Id}))

	user := User{Username: "inherit-default-on-register", Password: "unused-password-hash"}
	require.NoError(t, user.Insert(0))
	require.Zero(t, user.AffTierID)
	require.False(t, user.AffTierOverride)
	_, effectiveTier, err := GetInviterByAffCode(user.AffCode)
	// The new user's own code resolves using the current global default.
	require.NoError(t, err)
	require.NotNil(t, effectiveTier)
	require.Equal(t, tier.Id, effectiveTier.Id)
}

func TestPromotionGiftOnlyGroups(t *testing.T) {
	truncateTables(t)

	defaultTier := PromotionTier{Name: "default", Enabled: true, AllowedGroups: `["trial", " shared "]`}
	require.NoError(t, SavePromotionTier(&defaultTier))
	partnerTier := PromotionTier{Name: "partner", Enabled: true, AllowedGroups: `["shared", "partner"]`}
	require.NoError(t, SavePromotionTier(&partnerTier))
	disabledTier := PromotionTier{Name: "disabled", Enabled: false, AllowedGroups: `["retired"]`}
	require.NoError(t, SavePromotionTier(&disabledTier))
	require.NoError(t, SavePromotionSettings(PromotionSettings{Enabled: true, DefaultTierID: defaultTier.Id}))

	groups, err := GetPromotionGiftOnlyGroups()
	require.NoError(t, err)
	require.Equal(t, []string{"trial", "shared", "partner"}, groups)

	settings, err := GetPromotionSettings()
	require.NoError(t, err)
	settings.Enabled = false
	require.NoError(t, SavePromotionSettings(settings))

	groups, err = GetPromotionGiftOnlyGroups()
	require.NoError(t, err)
	require.Empty(t, groups)
}
