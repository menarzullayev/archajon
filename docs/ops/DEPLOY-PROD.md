# Prod deploy

Script: `scripts/deploy-prod.sh` (copied as is from the restored ops copy). It runs on the server.

It takes `/home/ubuntu/deploy.lock`, fast-forwards the prod checkout to the commit (refuses anything not ahead), runs install, migrate, builds (Mini App, admin, legal), restarts the four services and runs `scripts/post-deploy-smoke.sh`. No rollback (decision 46).

Run it from the repo root with a commit that is green on `main`:

```powershell
ssh -i ~/.ssh/oracle_cpclub ubuntu@158.180.41.118 "bash -s -- <commit-sha>" < scripts/deploy-prod.sh
```

Before running: the commit is on `origin/main`, its main CI run is green, and the list of new migrations since the last deploy is known. After running: check the four services are active, `/health` on api/bot/worker, smoke OK, and the schedules (`jobs.schedules`) are ok.
