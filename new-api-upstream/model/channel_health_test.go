package model

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// CHANNEL_HEALTH_TEST_DSN must point at an isolated, disposable test database.
// This same behavior suite is run against all three supported database engines.
func TestChannelHealthPersistence(t *testing.T) {
	var dialect gorm.Dialector = sqlite.Open(filepath.Join(t.TempDir(), "health.db"))
	switch os.Getenv("CHANNEL_HEALTH_TEST_DIALECT") {
	case "mysql":
		dialect = mysql.Open(os.Getenv("CHANNEL_HEALTH_TEST_DSN"))
	case "postgres":
		dialect = postgres.Open(os.Getenv("CHANNEL_HEALTH_TEST_DSN"))
	}
	db, err := gorm.Open(dialect, &gorm.Config{})
	require.NoError(t, err)
	previousMainDatabase := common.MainDatabaseType()
	previousLogDatabase := common.LogDatabaseType()
	databaseType := common.DatabaseTypeSQLite
	switch dialect.Name() {
	case "mysql":
		databaseType = common.DatabaseTypeMySQL
	case "postgres":
		databaseType = common.DatabaseTypePostgreSQL
	}
	common.SetDatabaseTypes(databaseType, databaseType)
	initCol()
	t.Cleanup(func() {
		common.SetDatabaseTypes(previousMainDatabase, previousLogDatabase)
		initCol()
	})
	versionQuery := "SELECT sqlite_version()"
	if dialect.Name() != "sqlite" {
		versionQuery = "SELECT version()"
	}
	var version string
	require.NoError(t, db.Raw(versionQuery).Scan(&version).Error)
	t.Logf("database=%s version=%s", dialect.Name(), version)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { _ = sqlDB.Close() })
	previous := DB
	DB = db
	t.Cleanup(func() { DB = previous })

	// Representative existing schema/data, including the relay metric unique index.
	require.NoError(t, db.AutoMigrate(&Channel{}, &PerfMetric{}, &ChannelHealthCheck{}))
	sentinel := PerfMetric{ModelName: "existing-model", Group: "existing-group", BucketTs: 12300, RequestCount: 7, SuccessCount: 6}
	require.NoError(t, db.Create(&sentinel).Error)
	for range 2 {
		require.NoError(t, db.AutoMigrate(&PerfMetric{}, &ChannelHealthCheck{}))
		require.True(t, db.Migrator().HasIndex(&ChannelHealthCheck{}, "idx_channel_health_group_time"))
		require.True(t, db.Migrator().HasIndex(&PerfMetric{}, "idx_perf_model_group_bucket"))
	}
	var existing PerfMetric
	require.NoError(t, db.First(&existing, sentinel.Id).Error)
	require.Equal(t, int64(7), existing.RequestCount)

	// A group is marked excluded only when every explicit and wildcard channel
	// that can serve it is in the configured exclusion list.
	require.NoError(t, db.Create(&[]Channel{
		{Id: 14, Group: "alpha"},
		{Id: 15, Group: "all"},
		{Id: 16, Group: "beta,gamma"},
	}).Error)
	excluded, err := IsChannelHealthGroupExcluded("alpha", []int{14, 15})
	require.NoError(t, err)
	require.True(t, excluded)
	partial, err := IsChannelHealthGroupExcluded("alpha", []int{14})
	require.NoError(t, err)
	require.False(t, partial, "a wildcard channel remains eligible for checks")
	wildcard, err := IsChannelHealthGroupExcluded("beta", []int{15, 16})
	require.NoError(t, err)
	require.True(t, wildcard)
	allGroup, err := IsChannelHealthGroupExcluded("all", []int{15})
	require.NoError(t, err)
	require.True(t, allGroup)
	noExclusions, err := IsChannelHealthGroupExcluded("alpha", nil)
	require.NoError(t, err)
	require.False(t, noExclusions)
	require.Equal(t, int64(6), existing.SuccessCount)
	duplicate := sentinel
	duplicate.Id = 0
	require.Error(t, db.Create(&duplicate).Error, "pre-existing uniqueness must be preserved")

	now := time.Unix(1800000100, 0)
	channel := &Channel{Id: 14, Group: "alpha,alpha,beta"}
	require.NoError(t, RecordChannelHealthCheck(nil, now.Unix(), true, 0))
	require.NoError(t, RecordChannelHealthCheck(&Channel{Id: 99, Group: ","}, now.Unix(), true, 0))
	empty, err := QueryChannelHealth("alpha", 8, now)
	require.NoError(t, err)
	require.Nil(t, empty.Summary)
	require.Empty(t, empty.SuccessSeries, "unsampled intervals must not become healthy")
	require.Equal(t, int64(96), (empty.WindowEnd-empty.WindowStart)/300+1)
	recentEmpty, err := QueryRecentChannelHealth("alpha", 96, now, 1800)
	require.NoError(t, err)
	require.Empty(t, recentEmpty.SuccessSeries)
	require.NotNil(t, recentEmpty.SuccessSeries)
	require.Nil(t, recentEmpty.Summary)

	require.NoError(t, RecordChannelHealthCheck(channel, now.Unix()-400, false, -50))
	require.NoError(t, RecordChannelHealthCheck(channel, now.Unix()-300, true, 200))
	require.NoError(t, RecordChannelHealthCheck(&Channel{Id: 15, Group: "all,alpha"}, now.Unix()-200, true, 100))
	require.NoError(t, RecordChannelHealthCheck(&Channel{Id: 16, Group: "gamma"}, now.Unix()-100, false, 10))
	var count int64
	require.NoError(t, db.Model(&ChannelHealthCheck{}).Count(&count).Error)
	require.Equal(t, int64(6), count, "deduplicate channel groups and wildcard coverage")
	result, err := QueryChannelHealth("alpha", 8, now)
	require.NoError(t, err)
	require.NotNil(t, result.Summary)
	require.InDelta(t, 200.0/3.0, result.Summary.SuccessRate, 0.0001)
	require.Equal(t, int64(100), result.Summary.AvgLatencyMs)
	require.Equal(t, now.Unix()-200, result.LastCheckedAt)
	require.Equal(t, "channel_checks", result.Source)
	require.Equal(t, int64(300), result.BucketSeconds)
	for i := 1; i < len(result.SuccessSeries); i++ {
		require.Less(t, result.SuccessSeries[i-1].Ts, result.SuccessSeries[i].Ts)
	}
	for _, group := range []string{"beta", "unknown"} {
		other, err := QueryChannelHealth(group, 8, now)
		require.NoError(t, err)
		require.NotNil(t, other.Summary)
		if group == "beta" {
			require.InDelta(t, result.Summary.SuccessRate, other.Summary.SuccessRate, 0.0001)
		} else {
			require.Equal(t, 100.0, other.Summary.SuccessRate, "wildcard channels serve any route group")
		}
	}
	blank, err := QueryChannelHealth("", 8, now)
	require.NoError(t, err)
	require.Nil(t, blank.Summary)

	// Old/future samples are excluded; cleanup only removes expired probe history.
	require.NoError(t, db.Create(&ChannelHealthCheck{ChannelID: 14, RouteGroup: "alpha", CheckedAt: now.Unix() - 31*86400, Success: true}).Error)
	require.NoError(t, db.Create(&ChannelHealthCheck{ChannelID: 14, RouteGroup: "alpha", CheckedAt: now.Unix() + 3600, Success: true}).Error)
	again, err := QueryChannelHealth("alpha", 8, now)
	require.NoError(t, err)
	require.Equal(t, result.Summary, again.Summary)
	require.NoError(t, RecordChannelHealthCheck(channel, now.Unix()-10, false, 50))
	require.NoError(t, db.Model(&ChannelHealthCheck{}).Where("checked_at < ?", now.Unix()-30*86400).Count(&count).Error)
	require.Zero(t, count)
	require.NoError(t, db.First(&existing, sentinel.Id).Error)
	require.Equal(t, int64(7), existing.RequestCount, "probes must never affect relay usage")
	failed, err := QueryChannelHealth("gamma", 8, now)
	require.NoError(t, err)
	require.NotNil(t, failed.Summary)
	require.Equal(t, 50.0, failed.Summary.SuccessRate, "real failures and wildcard success are both counted")

	cadence := &Channel{Id: 17, Group: "cadence"}
	require.NoError(t, RecordChannelHealthCheck(cadence, now.Unix()-600, true, 100))
	require.NoError(t, RecordChannelHealthCheck(cadence, now.Unix(), false, 200))
	tenMinute, err := QueryChannelHealth("cadence", 8, now, 600)
	require.NoError(t, err)
	require.Equal(t, int64(600), tenMinute.BucketSeconds)
	require.Equal(t, int64(48), (tenMinute.WindowEnd-tenMinute.WindowStart)/tenMinute.BucketSeconds+1)
	require.Equal(t, 2, len(tenMinute.SuccessSeries))
	require.Less(t, tenMinute.SuccessSeries[0].Ts, tenMinute.SuccessSeries[1].Ts)
	require.Equal(t, 100.0, tenMinute.SuccessSeries[0].SuccessRate)
	require.Equal(t, 0.0, tenMinute.SuccessSeries[1].SuccessRate)

	t.Run("recent checks grow past eight hours and roll only at the record limit", func(t *testing.T) {
		// Clear only the disposable fixture's probe table to isolate wildcard data.
		require.NoError(t, db.Where("1 = 1").Delete(&ChannelHealthCheck{}).Error)
		checks := make([]ChannelHealthCheck, 0, 113)
		for i := range 110 {
			checks = append(checks, ChannelHealthCheck{ChannelID: 30, RouteGroup: "history", CheckedAt: now.Unix() - int64(i)*1800, Success: i < 96, LatencyMs: 100})
		}
		checks = append(checks,
			ChannelHealthCheck{ChannelID: 31, RouteGroup: "all", CheckedAt: now.Unix() - 10, Success: false, LatencyMs: 200},
			ChannelHealthCheck{ChannelID: 32, RouteGroup: "unrelated", CheckedAt: now.Unix(), Success: false},
			ChannelHealthCheck{ChannelID: 30, RouteGroup: "history", CheckedAt: now.Unix() - 31*86400, Success: false},
			ChannelHealthCheck{ChannelID: 30, RouteGroup: "history", CheckedAt: now.Unix() + 1800, Success: true, LatencyMs: 100},
		)
		require.NoError(t, db.Create(&checks).Error)
		legacy, err := QueryChannelHealth("history", 8, now, 1800)
		require.NoError(t, err)
		require.Len(t, legacy.SuccessSeries, 16, "the old eight-hour window cannot grow past sixteen half-hour checks")
		recent, err := QueryRecentChannelHealth("history", 96, now, 1800)
		require.NoError(t, err)
		require.Len(t, recent.SuccessSeries, 96)
		require.Equal(t, 96, recent.SampleLimit)
		require.Equal(t, now.Unix(), recent.LastCheckedAt)
		require.Equal(t, now.Unix()-now.Unix()%1800-95*1800, recent.WindowStart)
		require.Equal(t, recent.WindowStart, recent.SuccessSeries[0].Ts)
		require.Equal(t, 100.0, recent.SuccessSeries[0].SuccessRate, "older failures outside the latest ninety-six intervals must not affect the summary")
		require.Equal(t, 50.0, recent.SuccessSeries[95].SuccessRate, "same-interval wildcard and group checks share one point before limiting")
		require.InDelta(t, 9600.0/97, recent.Summary.SuccessRate, 0.0001)
		require.Equal(t, int64(9800/97), recent.Summary.AvgLatencyMs)
		for i := 1; i < len(recent.SuccessSeries); i++ {
			require.Less(t, recent.SuccessSeries[i-1].Ts, recent.SuccessSeries[i].Ts)
		}
		advanced, err := QueryRecentChannelHealth("history", 96, now.Add(30*time.Minute), 1800)
		require.NoError(t, err)
		require.Len(t, advanced.SuccessSeries, 96)
		require.Equal(t, recent.SuccessSeries[1].Ts, advanced.SuccessSeries[0].Ts)
		require.Equal(t, recent.SuccessSeries[95].Ts+1800, advanced.SuccessSeries[95].Ts)
		all, err := QueryRecentChannelHealth("history", MaxChannelHealthSamples, now, 1800)
		require.NoError(t, err)
		require.Len(t, all.SuccessSeries, 110, "retention excludes expired and future records even with room left")
		require.NoError(t, db.Create(&ChannelHealthCheck{ChannelID: 33, RouteGroup: "sparse", CheckedAt: now.Unix() - 12*3600, Success: true}).Error)
		sparse, err := QueryRecentChannelHealth("sparse", 96, now, 1800)
		require.NoError(t, err)
		require.Len(t, sparse.SuccessSeries, 2, "missed intervals must stay absent; include only the old real check and the latest wildcard check")
		require.Equal(t, 100.0, sparse.SuccessSeries[0].SuccessRate)
		require.Equal(t, 0.0, sparse.SuccessSeries[1].SuccessRate)
	})
}
