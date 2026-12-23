# Set up private study on two phones

Everything under `public/` is public. The Worker limits study data to two directory identities. Each can see the other's four scoreboard totals. No names, email addresses, real IDs or credentials belong in Git. Use a private PC for administration and protect both phones with screen locks. Offline data stays available on the device even while Microsoft is unreachable.

## 1. Check the build

Run from the project root in PowerShell with Node 26 and npm. The first run downloads the pinned Wrangler CLI. The preview builds icons and checks the Worker bundle without deploying anything.

```powershell
node --test
node tools/deploy.mjs --dry-run
```

## 2. Prepare Cloudflare

1. Open [Workers & Pages](https://dash.cloudflare.com/) in the intended account. Check the Workers and D1 plan and allowances. Stick to the free plan. Stop before accepting an upgrade or a paid add-on.
2. Find or set the [workers.dev subdomain](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). Keep any existing subdomain unchanged. The app's origin will look like `https://ham-on-the-can-100.YOUR-SUBDOMAIN.workers.dev`. Make sure the Worker name is unused before the first deployment.
3. Sign in and check that Wrangler shows the correct account. Skip login if already connected. If several accounts appear, set `$env:CLOUDFLARE_ACCOUNT_ID` to the intended account ID in this PowerShell session.
4. Create the [D1 database](https://developers.cloudflare.com/d1/get-started/) once. On subsequent deployments, reuse its UUID. The database ID differs from the account ID.

```powershell
npx --yes wrangler@4.177.0 login --scopes account:read user:read workers_scripts:write d1:write
npx --yes wrangler@4.177.0 whoami
npx --yes wrangler@4.177.0 d1 create ham-on-the-can-100
$env:D1_DATABASE_ID = Read-Host "Database UUID"
```

## 3. Register Microsoft sign-in

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), open **Entra ID → App registrations → New registration**. Enter **Ham on the Can 100** and choose accounts in this organizational directory only.
2. Choose **Web** for the redirect platform. Append `/api/callback` to the HTTPS origin from step 2 and enter the result as the redirect URI. Choose **Register**. Leave implicit grants off. The Worker does the token exchange.
3. On **Overview**, note **Application (client) ID** and **Directory (tenant) ID**. Under **Entra ID → Users → All users**, open each allowed account and copy its **Object ID**. Keep their order fixed across deployments. A phone stores its offline progress under its assigned slot.
4. Under the app's **API permissions**, use delegated OpenID `openid` and `profile`. The app doesn't call Graph or need application permissions. Remove any unused default User.Read permission. Follow your organization's consent policy. For extra restriction, under **Enterprise applications**, find this app, assign both users under **Users and groups** and enable **Assignment required** in **Properties**.
5. Under **App registrations → Ham on the Can 100 → Certificates & secrets → Client secrets**, create a short-lived secret. Store the **Value** in a password manager when shown. Set a renewal reminder. This family app uses a shared client secret. Microsoft [recommends certificates or federated credentials for production services](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials).
6. More detail is in the [registration guide](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) and [authorization code flow guide](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow).

## 4. Publish

Create an ignored file named `.secrets.json` at the project root, outside `public/`. Replace these placeholders locally. Use the exact origin without a trailing slash. Never paste real values into chat or commit the file.

```json
{
  "APP_ORIGIN": "https://ham-on-the-can-100.YOUR-SUBDOMAIN.workers.dev",
  "TENANT_ID": "directory ID",
  "CLIENT_ID": "application ID",
  "CLIENT_SECRET": "secret value",
  "USER_ONE": "first object ID",
  "USER_TWO": "second object ID"
}
```

Confirm both filenames appear in the ignore check. The remote command creates missing tables, keeps existing progress, then uploads the Worker, static assets and secrets.

```powershell
git check-ignore .secrets.json wrangler.local.jsonc
node tools/deploy.mjs --remote
```

Keep the values in the password manager and remove the plaintext local file after use. Re-create it for redeployment or secret rotation. When rotating, deploy the new value and verify login before deleting the old credential in Entra.

## 5. Check both phones

1. Open the HTTPS address in Safari on iPhone or Chrome on Samsung. On iPhone, choose **Share → Add to Home Screen** and open as a web app. On Samsung, use **Install app** or **Add to Home screen** in the browser menu.
2. Launch from the new icon, start Microsoft sign-in and complete any organization verification. Return to the icon. If the sign-in page opened in another browser, the app may ask for the six-digit code on the return page. Enter it only in the app you started from. Never share it. Start again after ten minutes or five incorrect tries.
3. Close the app and reopen it. Each device should resume its own account. The session lifetime is 90 days, subject to device storage policies. To revoke active sessions, run `DELETE FROM sessions;` in this project's D1 console. This preserves saved progress but cannot remove a device's offline copy.
4. Complete different questions on each phone. Check the scoreboard. Try airplane mode after loading the lessons, answer once, close and reopen. Reconnect, let the app sync and confirm the answer on a second online browser signed into the same account. Verify that an unlisted account cannot sign in.
