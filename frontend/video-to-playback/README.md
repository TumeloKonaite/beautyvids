# Welcome to your Lovable project

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Use Bun for local development. This project has a committed `bun.lock`; install Bun using the
[official Linux instructions](https://bun.sh/docs/installation). On WSL, install `unzip` first if needed:

```sh
sudo apt install unzip
curl -fsSL https://bun.com/install | bash
```

If the installer cannot reach GitHub to download the binary, use the npm distribution instead:

```sh
npm install --global bun
```

Then, from this directory, install the exact locked dependencies and start the frontend against the local API through the Vite proxy:

```sh
bun install --frozen-lockfile
VITE_API_BASE_URL=/api bun run dev -- --host 0.0.0.0 --port 8082
```

The upload UI uses its mock API when `VITE_API_BASE_URL` is unset.

Open the Vite address in the browser. API calls use same-origin `/api/...` URLs
and Vite forwards them to `http://127.0.0.1:8080` by default, so the browser
does not need API CORS access. Set `VITE_API_PROXY_TARGET` if the API is hosted
elsewhere, such as on the Windows host when Vite runs in WSL. For video uploads
and playback, Garage still needs bucket CORS for the exact frontend origin; see
[`docs/garage-cors.md`](docs/garage-cors.md).

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS
