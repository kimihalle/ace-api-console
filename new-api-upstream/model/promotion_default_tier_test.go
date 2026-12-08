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
