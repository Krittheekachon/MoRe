# Local IMU playground

Run from the repository root with Docker Desktop running:

```powershell
node scripts/start-imu-sandbox.mjs
```

The launcher starts a dedicated PostgreSQL container, applies the repository migrations, seeds the catalog and a synthetic operator/device, and starts the web app, IMU acceptor and mock Raspberry Pi sender. It overrides the database URL and authentication keys for its child processes; it does not rewrite the root `.env` or use the existing patient database.

| Resource | Sandbox value |
| --- | --- |
| Login | http://localhost:3010/doctor/login |
| IMU console | http://localhost:3010/imu |
| WebSocket ingest | ws://127.0.0.1:3012/ws/imu/ingest |
| PostgreSQL | 127.0.0.1:5540 / more_imu_sandbox |
| Container | more-imu-sandbox-db |
| Volume | more_imu_sandbox_pgdata |
| Generated local credentials | .demo/imu-sandbox/access.json |

Open the generated credentials file locally and use `doctorLogin` / `doctorPassword`. Do not share or commit it. The file and keys remain stable between launches so recordings can be revisited. The sample device `pi-imu-sandbox` sends synthetic six-sensor, six-axis data, not patient measurements or calculated clinical angles.

After login, open `/imu`, select the sample device, start recording, stop, and export CSV/JSON. Refresh to verify saved recordings remain available.

For setup and protocol/PostgreSQL/WebSocket checks without starting the UI:

```powershell
node scripts/start-imu-sandbox.mjs --setup-only --check
```

Press Ctrl+C in the launch terminal to stop the child processes. The sandbox database and volume remain for later use. To stop only this database:

```powershell
docker stop more-imu-sandbox-db
```

Use the same `localhost` origin for login and the console. Sandbox cookies are separate from `127.0.0.1`, but browser cookies are not isolated by port: use a separate browser profile/private window if another MoRe instance is open on `localhost`. This launcher is intended for local HTTP testing; physical devices and production HTTPS/WSS require their own network and certificate configuration.
