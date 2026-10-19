package main

import (
	"context"
	"log"
	"os"

	"github.com/aws/aws-lambda-go/lambda"
	"github.com/jackc/pgx/v5/pgxpool"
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
	handler, err := server.New(pool, server.Environment())
	if err != nil {
		log.Fatal("invalid server configuration: ", err)
	}
	lambda.Start(lambdahttp.New(handler))
}
