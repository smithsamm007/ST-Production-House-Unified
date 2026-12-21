# STPH Production Engine (local prototype)
- engine.py: 50-director registry (distinct styles), SQLite job queue, 6/week rotation scheduler, pipeline runner (panels manifest -> ffmpeg assembly -> QC), status report
- chat.py: per-Director threads, isolated memory, commands status/new episode/style change/approve/reject/schedule
- commerce.py: affiliate/brand campaigns, disclosure, promo script generator, revenue ledger
Run: python3 engine.py registry|enqueue|run|status ; python3 chat.py init|send <slot> <msg>|thread <slot> ; python3 commerce.py demo|ledger
Tests: python3 -m unittest discover -s tests -v
Local only: no publishing/push/cloud. Cloud mapping in ~/workspace/your_files/STPH-24x7-Production-Architecture-2026-12-21.md

- hermes.py: HERMES operations executive — fleet, 6/week scheduler, worker heartbeat/health, failure retry/DLQ, quota ledger, daily ops report, gate escalations
Run HERMES: python3 hermes.py init|schedule|health|quota|report [path]|status
