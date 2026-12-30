/**
 * The web Worker: it serves the built files (wrangler.jsonc), and runs first for /partager only.
 * A share sent to /partager as a form (manifest share_target, step 12) is received by the service
 * worker of the installed app (public/share-target.js). Without one in charge (an app not updated
 * yet), it reaches the server: its text opens /partager as before, its files are said lost.
 */

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/partager') return redirectShare(request);
    return env.ASSETS.fetch(request);
  },
};

/** /partager with the text of a share sent as a form; `perdus` when it held files. */
export async function redirectShare(request: Request): Promise<Response> {
  const page = new URL('/partager', request.url);
  try {
    const form = await request.formData();
    for (const name of ['title', 'text', 'url']) {
      const value = form.get(name);
      if (typeof value === 'string' && value.trim() !== '') page.searchParams.set(name, value);
    }
    if (form.getAll('files').some((file) => typeof file !== 'string' && file.size > 0)) {
      page.searchParams.set('perdus', '1');
    }
  } catch {
    // Not a form: /partager says there is nothing to file.
  }
  return Response.redirect(page.href, 303);
}
