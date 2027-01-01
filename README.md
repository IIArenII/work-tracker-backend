# Work Tracker back end

This is a fork of the team project at [efeAky/work-tracker-backend](https://github.com/efeAky/work-tracker-backend), with security fixes added; it is not deployed, on purpose.

The original project was built together with [efeAky](https://github.com/efeAky), who owns the original repository.

Weekly task planning for teams: an Express and MongoDB REST API with admin, supervisor and worker roles. The front end is in [work-tracker-frontend](https://github.com/IIArenII/work-tracker-frontend).

The shared demo accounts (`demoworker@company.com` and `demosupervisor@company.com`) are view-only: the server refuses every change they try to make, never treats them as admin, and hides other users' email addresses from them.

## Development

Copy `.env.example` to `.env` and fill it in. The server does not start without a `JWT_SECRET` of at least 32 characters.

```sh
npm install
npm run dev         # start with reload
npm run typecheck   # source, scripts and tests
npm test            # uses its own throwaway MongoDB, never MONGODB_URI
npm run seed:admin  # first admin; needs SEED_ADMIN_PASSWORD
```

The first test run downloads a MongoDB binary. To use an installed one, set `MONGOMS_SYSTEM_BINARY` to the path of `mongod`.

In deployment, set `NODE_ENV=production`, so that the login cookie is sent over HTTPS only.

`TRUST_PROXY_HOPS` is the number of reverse proxies that you control in front of the API. Never set it higher than that, because visitors could then choose their own address.
