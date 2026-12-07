package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/net/html"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func storeTestDatabase(t *testing.T) *gorm.DB {
	t.Helper()
	var dialect gorm.Dialector = sqlite.Open(filepath.Join(t.TempDir(), "store.db"))
	switch os.Getenv("STORE_TEST_DIALECT") {
	case "mysql":
		dialect = mysql.Open(os.Getenv("STORE_TEST_DSN"))
	case "postgres":
		dialect = postgres.Open(os.Getenv("STORE_TEST_DSN"))
	}
	db, err := gorm.Open(dialect, &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	oldDB, oldLog := model.DB, model.LOG_DB
	oldRedis := common.RedisEnabled
	common.RedisEnabled = false
	oldMain, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
	model.DB, model.LOG_DB = db, db
	common.SetMainDatabaseType(common.DatabaseType(dialect.Name()))
	common.SetLogDatabaseType(common.DatabaseType(dialect.Name()))
	t.Setenv("LOG_SQL_DSN", "")
	master := common.IsMasterNode
	common.IsMasterNode = false
	err = model.InitLogDB()
	common.IsMasterNode = master
	require.NoError(t, err)
	t.Cleanup(func() {
		common.RedisEnabled = oldRedis
		model.DB, model.LOG_DB = oldDB, oldLog
		common.SetMainDatabaseType(oldMain)
		common.SetLogDatabaseType(oldLogType)
		_ = sqlDB.Close()
	})
	query := "SELECT version()"
	if dialect.Name() == "sqlite" {
		query = "SELECT sqlite_version()"
	}
	var version string
	require.NoError(t, db.Raw(query).Scan(&version).Error)
	t.Logf("database=%s version=%s", dialect.Name(), version)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Redemption{}, &model.Log{}, &model.PromotionSettings{}))
	return db
}

// This is the released order schema, before delivery metadata was introduced.
type legacyStoreOrder struct {
	Id              int `gorm:"primaryKey"`
	UserId          int `gorm:"index"`
	Amount          int64
	Money           float64
	TradeNo         string `gorm:"unique;type:varchar(255);index"`
	PaymentMethod   string `gorm:"type:varchar(50)"`
	PaymentProvider string `gorm:"type:varchar(50);default:''"`
	CreateTime      int64
	CompleteTime    int64
	Status          string
}

func (legacyStoreOrder) TableName() string { return "top_ups" }

func TestStoreDeliveryPersistence(t *testing.T) {
	db := storeTestDatabase(t)
	for _, upgrade := range []bool{false, true} {
		t.Run(fmt.Sprintf("upgrade=%t", upgrade), func(t *testing.T) {
			require.NoError(t, db.Migrator().DropTable(&model.TopUp{}))
			if upgrade {
				require.NoError(t, db.AutoMigrate(&legacyStoreOrder{}))
				require.NoError(t, db.Create(&legacyStoreOrder{TradeNo: "legacy", Amount: 7, Money: 12.34, Status: common.TopUpStatusPending}).Error)
			}
			for range 2 {
				require.NoError(t, db.AutoMigrate(&model.TopUp{}))
			}
			if upgrade {
				var legacy model.TopUp
				require.NoError(t, db.Where("trade_no = ?", "legacy").First(&legacy).Error)
				assert.Equal(t, int64(7), legacy.Amount)
				assert.Equal(t, 12.34, legacy.Money)
				assert.Empty(t, legacy.DeliveryMode)
				assert.Zero(t, legacy.RedemptionId)
				assert.Error(t, db.Create(&model.TopUp{TradeNo: "legacy"}).Error, "order uniqueness survives migration")
			}
			for _, provider := range []string{model.PaymentProviderEpay, model.PaymentProviderStripe, model.PaymentProviderCreem, model.PaymentProviderWaffo, model.PaymentProviderWaffoPancake, "manual"} {
				for _, mode := range []string{model.TopUpDeliveryBalance, model.TopUpDeliveryRedemption} {
					t.Run(provider+"/"+mode, func(t *testing.T) {
						user := &model.User{Username: common.GetUUID(), AffCode: common.GetRandomString(8), Status: common.UserStatusEnabled, Quota: 50}
						require.NoError(t, db.Create(user).Error)
						order := &model.TopUp{UserId: user.Id, Amount: 2, Money: 3, TradeNo: common.GetUUID(), PaymentMethod: provider, PaymentProvider: provider, Status: common.TopUpStatusPending, DeliveryMode: mode, CreditedQuota: 1200}
						require.NoError(t, order.Insert())
						settle := func() error {
							switch provider {
							case model.PaymentProviderEpay:
								_, err := model.RechargeEpay(order.TradeNo, "alipay", "")
								return err
							case model.PaymentProviderStripe:
								return model.Recharge(order.TradeNo, "customer", "")
							case model.PaymentProviderCreem:
								return model.RechargeCreem(order.TradeNo, "", "", "")
							case model.PaymentProviderWaffo:
								return model.RechargeWaffo(order.TradeNo, "")
							case model.PaymentProviderWaffoPancake:
								return model.RechargeWaffoPancake(order.TradeNo)
							default:
								return model.ManualCompleteTopUp(order.TradeNo, "")
							}
						}
						require.NoError(t, settle())
						require.NoError(t, settle(), "duplicate callback is idempotent")
						require.NoError(t, db.First(user, user.Id).Error)
						require.NoError(t, db.First(order, order.Id).Error)
						assert.Equal(t, common.TopUpStatusSuccess, order.Status)
						var count int64
						require.NoError(t, db.Model(&model.Redemption{}).Where("user_id = ?", user.Id).Count(&count).Error)
						if mode == model.TopUpDeliveryBalance {
							assert.Equal(t, 1250, user.Quota)
							assert.Zero(t, count)
							return
						}
						assert.Equal(t, 50, user.Quota, "issuing a code does not also credit the wallet")
						assert.Equal(t, int64(1), count)
						var code model.Redemption
						require.NoError(t, db.First(&code, order.RedemptionId).Error)
						assert.Equal(t, 1200, code.Quota)
						assert.Len(t, code.Key, 32)
						// A paid code can be gifted; redeem credits only its recipient, once.
						recipient := &model.User{Username: common.GetUUID(), AffCode: common.GetRandomString(8), Status: common.UserStatusEnabled}
						require.NoError(t, db.Create(recipient).Error)
						quota, err := model.Redeem(code.Key, recipient.Id)
						require.NoError(t, err)
						assert.Equal(t, 1200, quota)
						_, err = model.Redeem(code.Key, recipient.Id)
						assert.Error(t, err)
						require.NoError(t, db.First(recipient, recipient.Id).Error)
						assert.Equal(t, 1200, recipient.Quota)
					})
				}
			}
		})
	}
}

func TestStoreConcurrentAndFailedDelivery(t *testing.T) {
	db := storeTestDatabase(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}))
	user := &model.User{Username: common.GetUUID(), AffCode: common.GetRandomString(8), Quota: 10}
	require.NoError(t, db.Create(user).Error)
	order := &model.TopUp{UserId: user.Id, TradeNo: common.GetUUID(), Amount: 1, PaymentProvider: model.PaymentProviderEpay, Status: common.TopUpStatusPending, DeliveryMode: model.TopUpDeliveryRedemption, CreditedQuota: 321}
	require.NoError(t, order.Insert())
	start := make(chan struct{})
	var group sync.WaitGroup
	for range 4 {
		group.Go(func() { <-start; _, _ = model.RechargeEpay(order.TradeNo, "alipay", "") })
	}
	close(start)
	group.Wait()
	_, err := model.RechargeEpay(order.TradeNo, "alipay", "")
	require.NoError(t, err)
	var count int64
	require.NoError(t, db.Model(&model.Redemption{}).Where("user_id = ?", user.Id).Count(&count).Error)
	assert.Equal(t, int64(1), count)
	require.NoError(t, db.First(user, user.Id).Error)
	assert.Equal(t, 10, user.Quota)
	// A real database write failure must roll back payment status as well.
	require.NoError(t, db.Migrator().DropTable(&model.Redemption{}))
	broken := &model.TopUp{UserId: user.Id, TradeNo: common.GetUUID(), Amount: 1, PaymentProvider: model.PaymentProviderEpay, Status: common.TopUpStatusPending, DeliveryMode: model.TopUpDeliveryRedemption, CreditedQuota: 321}
	require.NoError(t, broken.Insert())
	_, err = model.RechargeEpay(broken.TradeNo, "alipay", "")
	require.Error(t, err)
	require.NoError(t, db.First(broken, broken.Id).Error)
	assert.Equal(t, common.TopUpStatusPending, broken.Status)
	assert.Zero(t, broken.RedemptionId)
	require.NoError(t, db.AutoMigrate(&model.Redemption{}))
	_, err = model.RechargeEpay(broken.TradeNo, "alipay", "")
	require.NoError(t, err)
}

func TestStoreCatalogOrdersAndOwnerAccess(t *testing.T) {
	db := storeTestDatabase(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}))
	oldQuotaPerUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500_000
	t.Cleanup(func() { common.QuotaPerUnit = oldQuotaPerUnit })
	user := &model.User{Username: common.GetUUID(), AffCode: common.GetRandomString(8), Group: "default", Quota: 10}
	require.NoError(t, db.Create(user).Error)
	oldPayment := *operation_setting.GetPaymentSetting()
	oldAddress, oldID, oldKey := operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey
	oldPrice, oldMethods := operation_setting.Price, operation_setting.PayMethods
	t.Cleanup(func() {
		*operation_setting.GetPaymentSetting() = oldPayment
		operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey = oldAddress, oldID, oldKey
		operation_setting.Price, operation_setting.PayMethods = oldPrice, oldMethods
	})
	operation_setting.GetPaymentSetting().ComplianceConfirmed = true
	operation_setting.GetPaymentSetting().ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	operation_setting.GetPaymentSetting().AmountOptions = []int{10}
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{10: .8}
	operation_setting.GetPaymentSetting().AmountBonus = map[int]float64{10: 2}
	operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey = "https://payments.example.test", "1", "fixture-only"
	operation_setting.Price, operation_setting.PayMethods = 1, []map[string]string{{"type": "alipay", "name": "Alipay"}}
	products := storeProducts("default")
	require.Len(t, products, 1)
	require.Len(t, products[0].Payments, 1)
	quote := products[0].Payments[0]
	assert.Equal(t, "8.00", quote.Money)
	assert.Equal(t, 2*int(common.QuotaPerUnit), quote.BonusQuota)
	assert.Equal(t, 12*int(common.QuotaPerUnit), quote.Quota)
	router := gin.New()
	router.Use(func(c *gin.Context) { id, _ := strconv.Atoi(c.GetHeader("X-Test-User")); c.Set("id", id) })
	router.POST("/orders", CreateStoreOrder)
	router.GET("/catalog", GetStoreCatalog)
	router.PUT("/option", UpdateOption)
	router.GET("/orders/:trade_no", GetStoreOrder)
	request := func(method, path, body string, userID int) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Test-User", fmt.Sprint(userID))
		router.ServeHTTP(recorder, req)
		return recorder
	}
	body := fmt.Sprintf(`{"product_id":"amount:10","payment_id":"epay:alipay","delivery_mode":"redemption","quoted_money":"8.00","quoted_currency":"CNY","quoted_quota":%d}`, quote.Quota)
	for _, mode := range []string{model.TopUpDeliveryBalance, model.TopUpDeliveryRedemption} {
		operation_setting.GetPaymentSetting().StoreDeliveryMode = mode
		catalog := request("GET", "/catalog", "", user.Id)
		var catalogResult struct {
			Data struct {
				DeliveryModes []string `json:"delivery_modes"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(catalog.Body.Bytes(), &catalogResult))
		assert.Equal(t, []string{mode}, catalogResult.Data.DeliveryModes)
		blockedBody := body
		if mode == model.TopUpDeliveryRedemption {
			blockedBody = strings.Replace(body, "redemption", "balance", 1)
		}
		assert.Contains(t, request("POST", "/orders", blockedBody, user.Id).Body.String(), "Selected delivery method is unavailable")
	}
	var orderCount int64
	require.NoError(t, db.Model(&model.TopUp{}).Where("user_id = ?", user.Id).Count(&orderCount).Error)
	assert.Zero(t, orderCount, "disabled delivery cannot create an order")
	invalidOption := request("PUT", "/option", `{"key":"payment_setting.store_delivery_mode","value":"unsupported"}`, user.Id)
	assert.Contains(t, invalidOption.Body.String(), "Invalid parameters")
	operation_setting.GetPaymentSetting().StoreDeliveryMode = "both"
	stale := request("POST", "/orders", strings.Replace(body, "8.00", "1.00", 1), user.Id)
	assert.Contains(t, stale.Body.String(), "Price changed")
	response := request("POST", "/orders", body, user.Id)
	assert.Contains(t, response.Body.String(), `"message":"success"`)
	var result struct {
		OrderID string `json:"order_id"`
		Data    struct {
			PaymentURL string `json:"payment_url"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &result))
	require.NotEmpty(t, result.OrderID)
	assert.Equal(t, storeEpayCheckoutURL(result.OrderID), result.Data.PaymentURL, "store purchases must return the protected checkout link instead of gateway MD5 fields")
	owner := request("GET", "/orders/"+result.OrderID, "", user.Id)
	assert.NotContains(t, owner.Body.String(), `"redemption":`)
	operation_setting.GetPaymentSetting().StoreDeliveryMode = "balance" // Existing orders retain their delivery snapshot.
	_, err := model.RechargeEpay(result.OrderID, "alipay", "")
	require.NoError(t, err)
	_, err = model.RechargeEpay(result.OrderID, "alipay", "")
	require.NoError(t, err, "duplicate payment callback remains idempotent")
	var settledOrder model.TopUp
	require.NoError(t, db.Where("trade_no = ?", result.OrderID).First(&settledOrder).Error)
	assert.Equal(t, quote.BonusQuota, settledOrder.BonusQuota)
	var redemption model.Redemption
	require.NoError(t, db.Where("id = ?", settledOrder.RedemptionId).First(&redemption).Error)
	assert.Equal(t, quote.Quota, redemption.Quota, "redemption code snapshots base plus bonus once")
	owner = request("GET", "/orders/"+result.OrderID, "", user.Id)
	assert.Contains(t, owner.Body.String(), `"redemption":`)
	assert.Equal(t, "no-store", owner.Header().Get("Cache-Control"))
	for _, id := range []int{0, user.Id + 999} {
		assert.Equal(t, http.StatusNotFound, request("GET", "/orders/"+result.OrderID, "", id).Code)
	}
	listed, _, err := model.GetUserTopUps(user.Id, &common.PageInfo{Page: 1, PageSize: 10})
	require.NoError(t, err)
	encoded, err := common.Marshal(listed)
	require.NoError(t, err)
	assert.NotContains(t, string(encoded), `"key":`, "plain codes never appear in list APIs")
}

func TestDirectTopUpBonusUsesOrderSnapshotExactlyOnce(t *testing.T) {
	db := storeTestDatabase(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}, &model.PromotionSettings{}))
	oldQuotaPerUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500_000
	t.Cleanup(func() { common.QuotaPerUnit = oldQuotaPerUnit })

	user := &model.User{Username: common.GetUUID(), AffCode: common.GetRandomString(8), Quota: 100}
	require.NoError(t, db.Create(user).Error)
	order := &model.TopUp{
		UserId:          user.Id,
		Amount:          10,
		TradeNo:         common.GetUUID(),
		PaymentMethod:   "alipay",
		PaymentProvider: model.PaymentProviderEpay,
		Status:          common.TopUpStatusPending,
		BonusQuota:      250_000,
	}
	require.NoError(t, order.Insert())

	_, err := model.RechargeEpay(order.TradeNo, "alipay", "")
	require.NoError(t, err)
	_, err = model.RechargeEpay(order.TradeNo, "alipay", "")
	require.NoError(t, err)
	require.NoError(t, db.First(user, user.Id).Error)
	assert.Equal(t, 100+10*int(common.QuotaPerUnit)+250_000, user.Quota)
	require.NoError(t, db.First(order, order.Id).Error)
	assert.Equal(t, 250_000, order.BonusQuota)
}

func TestStoreEpayCheckoutProtectsSignedParameters(t *testing.T) {
	db := storeTestDatabase(t)
	require.NoError(t, db.AutoMigrate(&model.TopUp{}))
	require.NoError(t, i18n.Init())
	oldPayment := *operation_setting.GetPaymentSetting()
	oldAddress, oldID, oldKey := operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey
	oldMethods, oldCallback := operation_setting.PayMethods, operation_setting.CustomCallbackAddress
	oldServer, oldOrigins, oldSecret := system_setting.ServerAddress, common.SessionCookieTrustedURLs, common.CryptoSecret
	t.Cleanup(func() {
		*operation_setting.GetPaymentSetting() = oldPayment
		operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey = oldAddress, oldID, oldKey
		operation_setting.PayMethods, operation_setting.CustomCallbackAddress = oldMethods, oldCallback
		system_setting.ServerAddress, common.SessionCookieTrustedURLs, common.CryptoSecret = oldServer, oldOrigins, oldSecret
	})
	operation_setting.GetPaymentSetting().ComplianceConfirmed = true
	operation_setting.GetPaymentSetting().ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	operation_setting.PayAddress, operation_setting.EpayId, operation_setting.EpayKey = "https://gateway.example.test", "1", "isolated-test-key"
	operation_setting.PayMethods = []map[string]string{{"type": "alipay"}, {"type": "wxpay"}}
	operation_setting.CustomCallbackAddress = "https://notify.example.test"
	system_setting.ServerAddress = "http://localhost:3000"
	common.SessionCookieTrustedURLs = []string{"https://shop.example.test"}
	common.CryptoSecret = "isolated-checkout-test-secret"
	user := &model.User{Username: common.GetUUID(), AffCode: common.GetRandomString(8), Group: "default", Quota: 123}
	require.NoError(t, db.Create(user).Error)
	router := gin.New()
	router.GET("/api/user/store/checkout/:trade_no/:signature", GetStoreEpayCheckout)
	request := func(path string) *httptest.ResponseRecorder {
		response := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Accept-Language", "zh-CN")
		req.Header.Set("User-Agent", "AlipayClient/10.6")
		req.Header.Set("X-Forwarded-Host", "untrusted.example.test")
		router.ServeHTTP(response, req)
		return response
	}
	for _, method := range []string{"alipay", "wxpay"} {
		t.Run(method, func(t *testing.T) {
			order := &model.TopUp{UserId: user.Id, TradeNo: common.GetUUID(), Amount: 10, Money: 8, PaymentProvider: model.PaymentProviderEpay, PaymentMethod: method, Status: common.TopUpStatusPending, DeliveryMode: model.TopUpDeliveryRedemption, CreditedQuota: 5000000, CreateTime: time.Now().Unix()}
			require.NoError(t, order.Insert())
			link, err := url.Parse(storeEpayCheckoutURL(order.TradeNo))
			require.NoError(t, err)
			assert.Equal(t, "shop.example.test", link.Host)
			assert.Empty(t, link.RawQuery, "the QR must not carry Epay's signed fields in the query")
			var originalFields map[string]string
			for _, suffix := range []string{"", "?from=scan&money=0.01&sign=modified&return_url=https%3A%2F%2Funtrusted.example.test", ""} {
				response := request(link.RequestURI() + suffix)
				require.Equal(t, http.StatusOK, response.Code, response.Body.String())
				assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
				assert.Equal(t, "no-referrer", response.Header().Get("Referrer-Policy"))
				assert.Equal(t, "DENY", response.Header().Get("X-Frame-Options"))
				assert.Contains(t, response.Header().Get("Content-Security-Policy"), "script-src 'nonce-")
				assert.Contains(t, response.Body.String(), "继续付款")
				assert.NotContains(t, response.Body.String(), operation_setting.EpayKey)
				assert.NotContains(t, response.Body.String(), "untrusted.example.test")
				fields := map[string]string{}
				tokens := html.NewTokenizer(strings.NewReader(response.Body.String()))
				for tokenType := tokens.Next(); tokenType != html.ErrorToken; tokenType = tokens.Next() {
					if tokenType != html.StartTagToken && tokenType != html.SelfClosingTagToken {
						continue
					}
					token := tokens.Token()
					attrs := map[string]string{}
					for _, attr := range token.Attr {
						attrs[attr.Key] = attr.Val
					}
					if token.Data == "form" {
						assert.Equal(t, "post", attrs["method"])
						assert.Equal(t, "https://gateway.example.test/submit.php", attrs["action"])
					}
					if token.Data == "input" {
						fields[attrs["name"]] = attrs["value"]
					}
				}
				assert.Equal(t, "8.00", fields["money"], "use the stored order price")
				assert.Equal(t, "mobile", fields["device"])
				assert.Equal(t, method, fields["type"])
				assert.Equal(t, "https://notify.example.test/api/user/epay/notify", fields["notify_url"])
				assert.Equal(t, "https://shop.example.test/console/plans?order="+order.TradeNo, fields["return_url"])
				verified, err := GetEpayClient().Verify(fields)
				require.NoError(t, err)
				assert.True(t, verified.VerifyStatus, "posted form values must match the MD5 signature")
				if originalFields == nil {
					originalFields = fields
				} else {
					assert.Equal(t, originalFields, fields, "scan tracking parameters and repeat scans must not change signed fields")
				}
			}
			// Demonstrate why adding scanner parameters to the old direct URL
			// invalidates the signature, while the new endpoint ignores them.
			originalFields["from"] = "scan"
			verified, err := GetEpayClient().Verify(originalFields)
			require.NoError(t, err)
			assert.False(t, verified.VerifyStatus)
			var stored model.TopUp
			require.NoError(t, db.First(&stored, order.Id).Error)
			assert.Equal(t, common.TopUpStatusPending, stored.Status, "opening checkout must never settle payment")
			assert.Zero(t, stored.RedemptionId)
			badSignature := link.Path[:len(link.Path)-64] + strings.Repeat("0", 64)
			assert.Equal(t, http.StatusNotFound, request(badSignature).Code)
			assert.Equal(t, http.StatusNotFound, request(strings.Replace(link.Path, order.TradeNo, "another-order", 1)).Code)
			for _, state := range []string{common.TopUpStatusSuccess, common.TopUpStatusExpired} {
				require.NoError(t, db.Model(order).Update("status", state).Error)
				assert.Equal(t, http.StatusGone, request(link.Path).Code)
			}
			require.NoError(t, db.Model(order).Updates(map[string]any{"status": common.TopUpStatusPending, "create_time": time.Now().Add(-31 * time.Minute).Unix()}).Error)
			assert.Equal(t, http.StatusGone, request(link.Path).Code)
			require.NoError(t, db.Model(order).Updates(map[string]any{"create_time": time.Now().Unix(), "payment_provider": model.PaymentProviderStripe}).Error)
			assert.Equal(t, http.StatusGone, request(link.Path).Code)
		})
	}
	var storedUser model.User
	require.NoError(t, db.First(&storedUser, user.Id).Error)
	assert.Equal(t, user.Quota, storedUser.Quota, "checkout must not change the wallet")
}
