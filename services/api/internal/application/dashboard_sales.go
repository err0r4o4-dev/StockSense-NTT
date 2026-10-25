package application

import "sort"

type dashboardSalesObservation struct {
	Date          string `json:"date"`
	QuantityMilli int64  `json:"quantity_milli"`
}

func aggregateDashboardSales(rows []dashboardSalesObservation) []dashboardSalesObservation {
	totals := make(map[string]int64, len(rows))
	for _, row := range rows {
		totals[row.Date] += row.QuantityMilli
	}
	dates := make([]string, 0, len(totals))
	for date := range totals {
		dates = append(dates, date)
	}
	sort.Strings(dates)
	result := make([]dashboardSalesObservation, 0, len(dates))
	for _, date := range dates {
		result = append(result, dashboardSalesObservation{Date: date, QuantityMilli: totals[date]})
	}
	return result
}
