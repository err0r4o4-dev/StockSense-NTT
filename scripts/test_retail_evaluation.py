import unittest
from retail_datasets.evaluation import select_runs, temporal_split, measured_metrics


class RetailEvaluationTests(unittest.TestCase):
    def test_selection_keeps_observed_gaps_and_uses_coverage_not_demand_values(self):
        rows = [('online','A','2010-01-01',1000),('online','A','2010-01-03',9000),('online','A','2010-01-04',1000),('online','B','2010-01-01',999999)]
        selected = select_runs(rows,limit=2)
        self.assertEqual(selected[0]['sku'],'A')
        self.assertEqual([p['date'] for p in selected[0]['series']],['2010-01-03','2010-01-04'])
        self.assertEqual(selected[1]['sku'],'B')

    def test_outer_holdout_is_excluded_from_worker_training(self):
        series=[{'date':f'2010-01-{day:02d}','quantity_milli':day*1000} for day in range(1,12)]
        training,holdout=temporal_split(series)
        self.assertEqual(len(training),4)
        self.assertEqual(training[-1]['date'],'2010-01-04')
        self.assertEqual(holdout[0]['date'],'2010-01-05')
        self.assertEqual(len(holdout),7)
        self.assertEqual(measured_metrics([1000,3000],[2000,2000]),{'mae_milli':1000.0,'mae_units':1.0,'wape':0.5})
        self.assertEqual(measured_metrics([1000],[0])['wape'],None)


if __name__=='__main__':
    unittest.main()
