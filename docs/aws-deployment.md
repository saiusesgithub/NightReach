# AWS deployment and cleanup

Both stacks use Asia Pacific (Hyderabad), `ap-south-2`. The browser calls a same-origin Next.js route, which forwards the request to `NIGHTREACH_SOLVER_URL` from the frontend Lambda environment. The current Next.js version is 16.5.3. Amplify's current SSR adapter supports the framework version in supported regions, including Mumbai. The deployment identity lacked Amplify access, so this deployment uses AWS Lambda Web Adapter to run the existing Next.js server. [Amplify SSR compatibility](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-supported-features.html) · [Lambda Web Adapter](https://aws.github.io/aws-lambda-web-adapter/)

The frontend serves the public landing page at `/`, the Hyderabad planner at `/planner`, and the Frostbridge test scenario at `/frostbridge`. A visual-only release updates `nightreach-web`. The planner continues to use the existing solver gateway.

| Resources | Configuration |
| --- | --- |
| `nightreach-optimizer` | Python 3.13 ZIP, 128 MB, 5-second timeout, HTTP API v2 wrapper around the existing solver |
| `nightreach-api` | HTTP API, auto-deployed `$default` stage, `POST /api/solve`, target 2 requests/sec with burst 4 |
| `nightreach-web` | Node.js 22 ZIP, Next.js standalone, Lambda Web Adapter x86 version 30, 512 MB, 14-second timeout |
| `nightreach-web-api` | HTTP API, auto-deployed `$default` stage, root and proxy routes, target 8 requests/sec with burst 15 |
| `nightreach-optimizer-execution` and `nightreach-web-execution` | Separate Lambda execution roles. Each inline `nightreach-log-writer` policy allows stream creation and event writes in its own log group. Each API has invocation permission for its own Lambda. |
| `/aws/lambda/nightreach-optimizer` and `/aws/lambda/nightreach-web` | CloudWatch log groups with seven-day retention |

The public optimizer accepts only bundled Hyderabad and Frostbridge scenarios. Both have 10 zones, 10 shelters and six candidates. Requests are limited to 8 KiB. Override IDs must belong to the selected scenario. The public budget is 0–100 units, travel limit is 0–10,000 meters, and per-site or per-zone increases and bed bundles are 0–500. Custom scenarios remain available through direct/local invocation. Browser calls are same-origin, so API CORS is unnecessary. The regional Lambda account quota is 10 concurrent invocations, below the pool size AWS requires for function reservations. The functions share the regional quota and the HTTP APIs apply per-route throttling. Throttling is best effort. [API Gateway throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html)

### Deploy, verify, and clean up

Run these commands from the repository root with a non-root AWS CLI deployment profile. It needs permission to manage the two named Lambda functions, their execution roles and CloudWatch log groups, and the HTTP APIs. The application roles only need the log-write permissions described above. Preserve the state files in `.nightreach-aws/` for updates and cleanup.

```powershell
aws sts get-caller-identity --profile ops-pilot
python deploy/aws.py deploy --target backend --profile ops-pilot --region ap-south-2
$solverUrl = (Get-Content -Raw .nightreach-aws/backend.json | ConvertFrom-Json).endpoint
python deploy/verify.py $solverUrl
python deploy/verify.py $solverUrl --scenario hyderabad

Push-Location frontend
npm.cmd ci
$env:NIGHTREACH_STANDALONE = '1'
npm.cmd run build
npm.cmd run typecheck
Pop-Location

python deploy/aws.py deploy --target frontend --profile ops-pilot --region ap-south-2 --solver-url $solverUrl
aws logs tail /aws/lambda/nightreach-optimizer --profile ops-pilot --region ap-south-2 --since 30m
```

The verifier compares full results with direct local solves after excluding runtime fields. The first HTTPS solve accommodated 563 people via nearest-first and 610 via optimization. Mill School's closure left 495 accommodated. Northbank Center ranked first for 20 extra beds under both objectives, with 630 accommodated normally and 515 in its worst closure. The first HTTPS solve took 725.7 ms round trip and the next took 250.4 ms. CloudWatch showed a 117.12 ms initialization on the first request and successful solve, resilience, and expansion invocations during the browser verification. These are measured synthetic runs. Network and cold-start times vary.

In the network-design release verification, the default 20-unit study took 460 ms of Lambda solver time and the 24-unit study took 629 ms. Three warm requests using the maximum public budget, travel limit, and per-site and per-zone increases evaluated all 64 configurations and took 1.85–1.87 seconds of solver time each, within the existing five-second Lambda timeout.

For Hyderabad, the default cloud solve took 216–223 ms round trip. The resilience audit took 304 ms, the 20-bed placement 652 ms, and network design 475 ms round trip. Three warm Hyderabad stress requests used the maximum public budget, travel limit and per-record increases. Each network request evaluated all 64 configurations in 2.02–2.03 seconds of solver time. At the same limits, the allocation and audit finished within 1.28 seconds of solver time. The 500-bed expansion took 3.95 seconds of solver time. The release used the existing five-second optimizer timeout, Lambda memory, APIs and throttles. The bundled map assets require no map-provider account or request fees.

For code-only updates, save and verify the current function ZIPs before deployment. Check the existing Lambda revision and use it with `aws lambda update-function-code --revision-id` to avoid overwriting another operator's update. Update the optimizer first when it is backward compatible. For rollback, upload the saved frontend ZIP first, wait for that function to finish updating, and then restore the saved optimizer ZIP. Verify the corresponding scenario after each restore.

After the demonstration, remove the frontend first, then the optimizer:

```powershell
python deploy/aws.py destroy --target frontend --profile ops-pilot --region ap-south-2
python deploy/aws.py destroy --target backend --profile ops-pilot --region ap-south-2
```

Billable components include HTTP API calls and transfers, Lambda requests and duration, and CloudWatch log ingestion and storage. A light demo month with up to 20,000 total gateway and Lambda requests, 2,000 GB-seconds of Lambda use, and under 0.1 GB each of logs and outbound transfer is estimated under US$1 before free tiers or credits. Actual charges depend on traffic and regional rates. Set an AWS Budget alert and remove the demo when it is no longer needed. Alerts, credits, and throttling do not cap charges. [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/) · [Lambda pricing](https://aws.amazon.com/lambda/pricing/) · [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/)
