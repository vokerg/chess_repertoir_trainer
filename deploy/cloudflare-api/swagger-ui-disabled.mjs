// The trial serves the product API only. Browser Swagger assets are deliberately
// absent from the edge bundle; the ordinary Node API retains its existing UI.
export default function disabledSwaggerUi() {
  throw new Error('Swagger UI is not part of the Cloudflare trial');
}
