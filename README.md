# Techlake website

The source for [techlake.co](https://techlake.co), the website of Techlake Ltd. It's built with [Astro](https://astro.build).

## Getting started

You need Docker and the Node version in `.nvmrc`.

```sh
npm ci
npm run build
npm run preview
```

The last command prints a link to the site on your computer, and another for a phone on the same Wi-Fi. Forms don't send real messages from the preview.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run build` | Builds the site |
| `npm run preview` | Shows the built site on your computer |
| `npm run preview:stop` | Stops the preview |
| `npm run check` | Checks the code |
| `npm test` | Runs the browser tests |

## Making a change

1. Create a branch from `main`.
2. Make the change, then run `npm run check` and `npm test`.
3. Open a pull request and wait for the checks to pass before merging.

Never commit passwords, keys or personal data.

## Reporting a security problem

Email [info@techlake.co](mailto:info@techlake.co). Please don't open a public issue.
