package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestTopUpBonusUsesExactAmountAndDoesNotChangePayableAmount(t *testing.T) {
	oldPayment := *operation_setting.GetPaymentSetting()
	oldQuotaPerUnit := common.QuotaPerUnit
	oldDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	oldPrice := operation_setting.Price
	t.Cleanup(func() {
		*operation_setting.GetPaymentSetting() = oldPayment
		common.QuotaPerUnit = oldQuotaPerUnit
		operation_setting.GetGeneralSetting().QuotaDisplayType = oldDisplayType
		operation_setting.Price = oldPrice
	})

	common.QuotaPerUnit = 500_000
	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{10: 2.5}
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{10: .8}
	operation_setting.Price = 1

	base, bonus, total, err := getTopUpQuotaWithBonus(10)
	require.NoError(t, err)
	assert.Equal(t, 5_000_000, base)
	assert.Equal(t, 1_250_000, bonus)
	assert.Equal(t, 6_250_000, total)
	assert.Equal(t, 8.0, getPayMoney(10, "default"), "bonus must not reduce or increase payment")

	_, bonus, total, err = getTopUpQuotaWithBonus(11)
	require.NoError(t, err)
	assert.Zero(t, bonus, "bonus is an exact amount match, not a threshold")
	assert.Equal(t, 5_500_000, total)
}

func TestTopUpBonusUsesTokenUnitsAndHonorsWalletCeiling(t *testing.T) {
	oldPayment := *operation_setting.GetPaymentSetting()
	oldQuotaPerUnit := common.QuotaPerUnit
	oldDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	t.Cleanup(func() {
		*operation_setting.GetPaymentSetting() = oldPayment
		common.QuotaPerUnit = oldQuotaPerUnit
		operation_setting.GetGeneralSetting().QuotaDisplayType = oldDisplayType
	})

	common.QuotaPerUnit = 500_000
	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeTokens
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{1_000_000: 0.5}
	base, bonus, total, err := getTopUpQuotaWithBonus(1_000_000)
	require.NoError(t, err)
	assert.Equal(t, 1_000_000, base)
	assert.Equal(t, 250_000, bonus, "$0.50 bonus is converted to quota even when the display unit is tokens")
	assert.Equal(t, 1_250_000, total)

	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
	maxAmount := getMaxTopUpAmount()
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{int(maxAmount): 1}
	_, _, _, err = getTopUpQuotaWithBonus(maxAmount)
	require.Error(t, err, "base plus bonus cannot exceed MaxWalletQuota")
}

func TestStripeBaseUsesGroupRatioButBonusStaysFixed(t *testing.T) {
	oldPayment := *operation_setting.GetPaymentSetting()
	oldQuotaPerUnit := common.QuotaPerUnit
	oldDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	oldTopupGroupRatio := common.TopupGroupRatio2JSONString()
	t.Cleanup(func() {
		*operation_setting.GetPaymentSetting() = oldPayment
		common.QuotaPerUnit = oldQuotaPerUnit
		operation_setting.GetGeneralSetting().QuotaDisplayType = oldDisplayType
		require.NoError(t, common.UpdateTopupGroupRatioByJSONString(oldTopupGroupRatio))
	})

	common.QuotaPerUnit = 500_000
	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{10: 2}
	require.NoError(t, common.UpdateTopupGroupRatioByJSONString(`{"vip":2}`))
	base, bonus, total, err := getStripeQuotaWithBonus(10, "vip")
	require.NoError(t, err)
	assert.Equal(t, 10_000_000, base)
	assert.Equal(t, 1_000_000, bonus, "bonus amount is fixed and is not multiplied by the Stripe group ratio")
	assert.Equal(t, 11_000_000, total)
}

func TestAmountBonusOptionValidation(t *testing.T) {
	for _, invalid := range []string{`null`, `[]`, `{"0":1}`, `{"10":-1}`, `{"10":"2"}`, `not-json`} {
		assert.Error(t, validateAmountBonusOption(invalid), invalid)
	}
	assert.NoError(t, validateAmountBonusOption(`{}`))
	assert.NoError(t, validateAmountBonusOption(`{"10":2.5,"50":0}`))
}

func TestTopUpInfoPublishesBonusMap(t *testing.T) {
	oldPayment := *operation_setting.GetPaymentSetting()
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{10: 2.5}
	t.Cleanup(func() { *operation_setting.GetPaymentSetting() = oldPayment })

	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/user/topup/info", nil)
	GetTopUpInfo(ctx)
	assert.Contains(t, recorder.Body.String(), `"amount_bonus":{"10":2.5}`)
}

func TestTopUpAmountQuoteRejectsWalletOverflowFromBonus(t *testing.T) {
	oldPayment := *operation_setting.GetPaymentSetting()
	oldQuotaPerUnit := common.QuotaPerUnit
	oldDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	oldDB := model.DB
	common.QuotaPerUnit = 500_000
	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeUSD
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{1: 1}
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}))
	model.DB = db
	t.Cleanup(func() {
		*operation_setting.GetPaymentSetting() = oldPayment
		common.QuotaPerUnit = oldQuotaPerUnit
		operation_setting.GetGeneralSetting().QuotaDisplayType = oldDisplayType
		model.DB = oldDB
		sqlDB, dbErr := db.DB()
		if dbErr == nil {
			_ = sqlDB.Close()
		}
	})

	user := &model.User{Id: 42, Username: "bonus-capacity", Group: "default", Quota: common.MaxWalletQuota - 500_000}
	require.NoError(t, db.Create(user).Error)
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Set("id", user.Id)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/user/amount", strings.NewReader(`{"amount":1}`))
	ctx.Request.Header.Set("Content-Type", "application/json")
	RequestAmount(ctx)
	assert.Contains(t, recorder.Body.String(), `"message_key":"Top-up quota limit exceeded"`)
}
