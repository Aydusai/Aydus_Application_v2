/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Readable space URLs, served by the Spaces page: /campaigns/higgsfield,
  // /divisions/finance. Old /sheets?c=<id> links still work and forward here.
  async rewrites() {
    return [
      { source: "/campaigns/:slug", destination: "/sheets?space=:slug&k=CAMPAIGN" },
      { source: "/divisions/:slug", destination: "/sheets?space=:slug&k=DIVISION" },
    ];
  },
  // Google profile images (used as user avatars).
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" }
    ]
  },
  experimental: {
    // Next 15 defaults dynamic staleTime to 0, so every navigation refetches the
    // whole tree — including the portal layout's six queries — even when you're
    // going back to a page you just left. On a sleepy free-tier database that
    // reads as a click that didn't register.
    //
    // Holding the client router cache briefly makes repeat navigation instant.
    // It can't show stale data after an edit: every action calls
    // revalidatePath and the client calls router.refresh(), both of which
    // discard this cache.
    staleTimes: { dynamic: 30, static: 180 }
  }
};

export default nextConfig;
