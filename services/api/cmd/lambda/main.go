package main

import (
	"context"
	"log"
	"os"
	"time"

	"github.com/aws/aws-lambda-go/lambda"
	"github.com/jackc/pgx/v5/pgxpool"
	"stocksense/services/api/internal/application"
	"stocksense/services/api/internal/platform/dailyforecast"
	"stocksense/services/api/internal/platform/lambdahttp"
	"stocksense/services/api/internal/platform/server"
)

func main() {
	cfg, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal("invalid database configuration")
	}
	cfg.MaxConns = 4
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		log.Fatal("database initialization failed")
	}
	defer pool.Close()
	if os.Getenv("STOCKSENSE_LAMBDA_MODE") == "daily-forecast" {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		err := server.ValidateRuntimeRole(ctx, pool)
		cancel()
		if err != nil {
			log.Fatal("invalid daily forecast database role")
		}
		api := application.New(pool, os.Getenv("AI_WORKER_URL"), os.Getenv("AI_WORKER_TOKEN"), nil)
		lambda.Start(dailyforecast.New(func(ctx context.Context, now time.Time, preview bool) (any, error) {
			stats, err := api.RefreshDailyForecasts(ctx, now, preview)
			log.Printf("daily_forecast organizations=%d considered=%d eligible=%d refreshed=%d already_done=%d skipped=%d failed=%d preview=%t", stats.Organizations, stats.Considered, stats.Eligible, stats.Refreshed, stats.AlreadyDone, stats.Skipped, stats.Failed, stats.Preview)
			return stats, err
		}, time.Now))
		return
	}
	handler, err := server.New(pool, server.Environment())
	if err != nil {
		log.Fatal("invalid server configuration: ", err)
	}
	lambda.Start(lambdahttp.New(handler))
}
