import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "@remix-run/react";
import { FLATICON_UICONS_CSS_URL } from "./utils/flaticon";

export default function App() {
  return (
    <html>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link rel="preconnect" href="https://cdn-uicons.flaticon.com" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <link rel="stylesheet" href={FLATICON_UICONS_CSS_URL} />
        <style>{`i.fi { display: inline-flex; align-items: center; justify-content: center; line-height: 1; vertical-align: middle; font-style: normal; font-weight: 400; } i.fi::before { display: block; line-height: 1 !important; }`}</style>
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
