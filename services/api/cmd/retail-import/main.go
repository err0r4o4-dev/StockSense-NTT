package main

import (
	"context"
	"fmt"
	"os"
	"time"

	"stocksense/services/api/internal/retailimport"
)

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if deadline := os.Getenv("RETAIL_IMPORT_DEADLINE"); deadline != "" {
		if d, err := time.ParseDuration(deadline); err == nil {
			ctx, cancel = context.WithTimeout(ctx, d)
			defer cancel()
		}
	}
	runner, err := retailimport.NewRunner(ctx)
	if err == nil {
		var sources []retailimport.SourceConfig
		sources, err = retailimport.LoadSourceConfigs()
		if err == nil {
			err = runner.Run(ctx, sources)
		}
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "retail import failed: %v\n", err)
		os.Exit(1)
	}
	fmt.Println("retail import complete")
}
