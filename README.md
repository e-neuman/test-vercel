# Foodlog

Next.js frontend and OAuth-protected MCP server with Neon Postgres. Configure the production Neon Better Auth OAuth provider with login URL https://nutrition-tracker-sable-phi.vercel.app/auth/sign-in, consent URL https://nutrition-tracker-sable-phi.vercel.app/auth/consent and MCP server https://nutrition-tracker-sable-phi.vercel.app/mcp. Add https://nutrition-tracker-sable-phi.vercel.app as a trusted domain. Enable CIMD, leave legacy dynamic registration off. DATABASE_URL and NEON_AUTH_BASE_URL are server-only Vercel environment variables. The MCP server scopes every database query to the verified access-token subject and creates its own tables upon first authenticated tool call. The landing page is still a local-only prototype; it does not display the database log yet. Never commit secrets or food data.

Tools: add_ingredient, search_ingredients, log_meal, get_daily_log. Connect with ChatGPT's custom MCP server setup using OAuth.

Browser sessions use the same-origin Next.js Neon Auth proxy at `/api/auth/[...path]`. Set `NEON_AUTH_COOKIE_SECRET` as a server-only sensitive environment variable (32+ random characters). Do not commit the value.