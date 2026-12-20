"""Deploy or remove NightReach Lambda and HTTP API stacks with the AWS CLI."""

import argparse
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from time import sleep
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
POLICY = "nightreach-log-writer"
TAGS = {"Project": "NightReach"}
LAMBDA_ADAPTER = "753240598075:layer:LambdaAdapterLayerX86:30"


class AwsError(RuntimeError):
    pass


def aws(args, *command, spec=None):
    argv = ["aws", *command, "--profile", args.profile, "--region", args.region,
            "--no-cli-pager", "--output", "json"]
    if spec is not None:
        argv.extend(("--cli-input-json", json.dumps(spec)))
    process = subprocess.run(argv, capture_output=True, text=True, check=False)
    if process.returncode:
        raise AwsError(process.stderr.strip())
    return json.loads(process.stdout) if process.stdout.strip() else None


def ignore_missing(args, *command, spec=None):
    try:
        return aws(args, *command, spec=spec)
    except AwsError as error:
        if "ResourceNotFoundException" not in str(error) and "NoSuchEntity" not in str(error) and "NotFoundException" not in str(error):
            raise
        return None


def zip_backend(path):
    package = ROOT / "nightreach"
    with ZipFile(path, "w", compression=ZIP_DEFLATED) as archive:
        for source in sorted([*package.glob("*.py"), package / "winter_city.json", package / "hyderabad.json"]):
            archive.write(source, source.relative_to(ROOT).as_posix())


def zip_frontend(path):
    output = ROOT / "frontend" / ".next"
    standalone = output / "standalone"
    server = standalone / "frontend" / "server.js"
    if not server.is_file():
        server = standalone / "server.js"
    if not server.is_file():
        raise AwsError("Build the frontend with NIGHTREACH_STANDALONE=1 first.")
    relative_app = server.parent.relative_to(standalone)
    with ZipFile(path, "w", compression=ZIP_DEFLATED) as archive:
        for source in sorted(standalone.rglob("*")):
            relative = source.relative_to(standalone)
            if source.is_file() and not any(
                item.startswith(".env") or item.startswith("sharp-win32") or item.startswith("swc-win32")
                for item in relative.parts
            ):
                archive.write(source, relative.as_posix())
        for source in sorted((output / "static").rglob("*")):
            if source.is_file():
                relative = relative_app / ".next" / "static" / source.relative_to(output / "static")
                archive.write(source, relative.as_posix())
        public = ROOT / "frontend" / "public"
        for source in sorted(public.rglob("*")):
            if source.is_file():
                relative = relative_app / "public" / source.relative_to(public)
                archive.write(source, relative.as_posix())
        bootstrap = ZipInfo("run.sh")
        bootstrap.create_system = 3
        bootstrap.external_attr = 0o100755 << 16
        archive.writestr(bootstrap, f"#!/bin/sh\nexec node {server.relative_to(standalone).as_posix()}\n")


def resource_names(args):
    function = "nightreach-web" if args.target == "frontend" else "nightreach-optimizer"
    api = "nightreach-web-api" if args.target == "frontend" else "nightreach-api"
    return function, f"{function}-execution", f"/aws/lambda/{function}", api


def deploy(args, state, save):
    account, region = state["account"], state["region"]
    is_web = args.target == "frontend"
    FUNCTION, ROLE, LOG_GROUP, API = resource_names(args)
    if "role_arn" not in state:
        if ignore_missing(args, "iam", "get-role", "--role-name", ROLE):
            raise AwsError(f"Found {ROLE} without this deployment's state. Use the matching state file.")
        role = aws(args, "iam", "create-role", spec={
            "RoleName": ROLE,
            "AssumeRolePolicyDocument": json.dumps({
                "Version": "2012-10-17", "Statement": [{
                    "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"},
                    "Action": "sts:AssumeRole",
                }],
            }),
            "Tags": [{"Key": key, "Value": value} for key, value in TAGS.items()],
        })
        state["role_arn"] = role["Role"]["Arn"]
        save()
    if not state.get("log_group"):
        matches = aws(args, "logs", "describe-log-groups", "--log-group-name-prefix", LOG_GROUP)
        if any(group["logGroupName"] == LOG_GROUP for group in matches["logGroups"]):
            raise AwsError(f"Found {LOG_GROUP} without this deployment's state.")
        aws(args, "logs", "create-log-group", spec={"logGroupName": LOG_GROUP, "tags": TAGS})
        state["log_group"] = LOG_GROUP
        save()
    aws(args, "logs", "put-retention-policy", "--log-group-name", LOG_GROUP, "--retention-in-days", "7")
    aws(args, "iam", "put-role-policy", spec={
        "RoleName": ROLE, "PolicyName": POLICY,
        "PolicyDocument": json.dumps({"Version": "2012-10-17", "Statement": [{
            "Effect": "Allow",
            "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
            "Resource": f"arn:aws:logs:{region}:{account}:log-group:{LOG_GROUP}:log-stream:*",
        }]}),
    })

    with TemporaryDirectory(dir=Path(args.state).resolve().parent) as directory:
        archive = Path(directory) / "function.zip"
        (zip_frontend if is_web else zip_backend)(archive)
        configuration = {
            "FunctionName": FUNCTION, "Role": state["role_arn"], "Runtime": "python3.13",
            "Handler": "nightreach.aws_http.http_handler", "MemorySize": 128, "Timeout": 5,
        }
        if is_web:
            configuration.update({
                "Runtime": "nodejs22.x", "Handler": "run.sh", "MemorySize": 512, "Timeout": 14,
                "Layers": [f"arn:aws:lambda:{region}:{LAMBDA_ADAPTER}"],
                "Environment": {"Variables": {
                    "AWS_LAMBDA_EXEC_WRAPPER": "/opt/bootstrap", "PORT": "8080", "HOSTNAME": "0.0.0.0",
                    "NIGHTREACH_SOLVER_URL": args.solver_url,
                }},
            })
        if state.get("function"):
            aws(args, "lambda", "update-function-code", "--function-name", FUNCTION,
                "--zip-file", f"fileb://{archive.as_posix()}")
            aws(args, "lambda", "wait", "function-updated-v2", "--function-name", FUNCTION)
            function = aws(args, "lambda", "update-function-configuration", spec=configuration)
            aws(args, "lambda", "wait", "function-updated-v2", "--function-name", FUNCTION)
        else:
            if ignore_missing(args, "lambda", "get-function-configuration", "--function-name", FUNCTION):
                raise AwsError(f"Found {FUNCTION} without this deployment's state.")
            # IAM trust changes may take a few seconds to propagate.
            for attempt in range(8):
                try:
                    function = aws(args, "lambda", "create-function", "--zip-file",
                                   f"fileb://{archive.as_posix()}", spec={**configuration, "Tags": TAGS})
                    break
                except AwsError as error:
                    if "cannot be assumed" not in str(error) or attempt == 7:
                        raise
                    sleep(4)
            state["function"] = FUNCTION
            save()
            aws(args, "lambda", "wait", "function-active-v2", "--function-name", FUNCTION)

    limits = aws(args, "lambda", "get-account-settings")["AccountLimit"]
    if limits["UnreservedConcurrentExecutions"] >= 102 and "reserved_concurrency" not in state:
        aws(args, "lambda", "put-function-concurrency", "--function-name", FUNCTION,
            "--reserved-concurrent-executions", "2")
        state["reserved_concurrency"] = 2
    state["regional_concurrency"] = limits["ConcurrentExecutions"]
    save()

    if not state.get("api_id"):
        existing = aws(args, "apigatewayv2", "get-apis")
        if any(item["Name"] == API for item in existing.get("Items", [])):
            raise AwsError(f"Found {API} without this deployment's state.")
        api = aws(args, "apigatewayv2", "create-api", spec={"Name": API, "ProtocolType": "HTTP", "Tags": TAGS})
        endpoint = api["ApiEndpoint"] if is_web else api["ApiEndpoint"] + "/api/solve"
        state.update(api_id=api["ApiId"], endpoint=endpoint)
        save()
    api_id = state["api_id"]
    if not state.get("integration_id"):
        integration = aws(args, "apigatewayv2", "create-integration", spec={
            "ApiId": api_id, "IntegrationType": "AWS_PROXY", "IntegrationUri": function["FunctionArn"],
            "PayloadFormatVersion": "2.0", "TimeoutInMillis": 15_000 if is_web else 6000,
        })
        state["integration_id"] = integration["IntegrationId"]
        save()
    routes = state.setdefault("routes", {})
    if "route_id" in state:
        routes["POST /api/solve"] = state.pop("route_id")
    for route_key in ("ANY /", "ANY /{proxy+}") if is_web else ("POST /api/solve",):
        if route_key not in routes:
            route = aws(args, "apigatewayv2", "create-route", spec={
                "ApiId": api_id, "RouteKey": route_key,
                "Target": "integrations/" + state["integration_id"],
            })
            routes[route_key] = route["RouteId"]
            save()
    if not state.get("invoke_permission"):
        aws(args, "lambda", "add-permission", spec={
            "FunctionName": FUNCTION, "StatementId": "AllowNightReachHttpApi",
            "Action": "lambda:InvokeFunction", "Principal": "apigateway.amazonaws.com",
            "SourceArn": f"arn:aws:execute-api:{region}:{account}:{api_id}/$default/"
                         + ("*/*" if is_web else "POST/api/solve"),
        })
        state["invoke_permission"] = True
        save()
    aws(args, "apigatewayv2", "update-stage" if state.get("stage") else "create-stage", spec={
        "ApiId": api_id, "StageName": "$default", "AutoDeploy": True,
        "DefaultRouteSettings": {"ThrottlingRateLimit": 8 if is_web else 2,
                                 "ThrottlingBurstLimit": 15 if is_web else 4},
    })
    state["stage"] = "$default"
    save()
    print(state["endpoint"])


def destroy(args, state, save):
    _, ROLE, _, _ = resource_names(args)
    resources = [
        ("api_id", ("apigatewayv2", "delete-api", "--api-id")),
        ("function", ("lambda", "delete-function", "--function-name")),
        ("log_group", ("logs", "delete-log-group", "--log-group-name")),
    ]
    for key, command in resources:
        if key in state:
            ignore_missing(args, *command, state[key])
            del state[key]
            save()
    if state.get("role_arn"):
        ignore_missing(args, "iam", "delete-role-policy", "--role-name", ROLE, "--policy-name", POLICY)
        ignore_missing(args, "iam", "delete-role", "--role-name", ROLE)
        del state["role_arn"]
        save()
    print("NightReach backend resources removed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("deploy", "destroy"))
    parser.add_argument("--profile", required=True)
    parser.add_argument("--region", required=True)
    parser.add_argument("--target", choices=("backend", "frontend"), default="backend")
    parser.add_argument("--solver-url")
    parser.add_argument("--state")
    args = parser.parse_args()
    state_path = Path(args.state or ROOT / ".nightreach-aws" / f"{args.target}.json").resolve()
    args.state = state_path
    if args.target == "frontend" and args.action == "deploy" and not args.solver_url:
        parser.error("--solver-url is required for the frontend")
    try:
        identity = aws(args, "sts", "get-caller-identity")
        if identity["Arn"].endswith(":root"):
            raise AwsError("Use a non-root deployment identity.")
        scope = {"account": identity["Account"], "region": args.region}
        state = (json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists()
                 else {**scope, "target": args.target})
        if any(state.get(key) != value for key, value in scope.items()) or state.get("target", "backend") != args.target:
            raise AwsError("AWS account, Region, or deployment target does not match this state file.")
        state["target"] = args.target
        if args.action == "destroy" and not state_path.exists():
            raise AwsError("A deployment state file is required for cleanup.")
        state_path.parent.mkdir(parents=True, exist_ok=True)

        def save():
            temporary = state_path.with_suffix(".tmp")
            temporary.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
            os.replace(temporary, state_path)

        if args.action == "deploy":
            deploy(args, state, save)
        else:
            destroy(args, state, save)
            state_path.unlink()
    except AwsError as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
