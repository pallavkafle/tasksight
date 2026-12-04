# Offline replay evals

Cases: 50

For ask cases, retrieval and groundedness are fixture-consistency checks (recorded retrieved IDs vs expected IDs, and citations vs recorded retrieved/existing IDs); live vector retrieval quality is not measured.

| Metric                               |  Score | Threshold | Status |
| ------------------------------------ | -----: | --------: | ------ |
| JSON validity                        | 100.0% |    100.0% | PASS   |
| Field accuracy                       | 100.0% |    100.0% | PASS   |
| Ask retrieval fixture consistency@5  | 100.0% |    100.0% | PASS   |
| Ask groundedness fixture consistency | 100.0% |    100.0% | PASS   |
| Injection fixtures (6)               | 100.0% |    100.0% | PASS   |

Overall: PASS
