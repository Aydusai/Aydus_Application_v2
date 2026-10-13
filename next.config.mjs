/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // /projects lists every project (the Spaces page). A project itself lives at
  // /<slug>, served by the same route as a person's Board. The older
  // /projects/<slug>, /campaigns/<slug>, /divisions/<slug> and /sheets?c=<id>
  // links still work: the Spaces page forwards them to /<slug>.
  async rewrites() {
    return [
      { source: "/spaces", destination: "/sheets" },
      { source: "/projects", destination: "/sheets" },
      { source: "/projects/:slug", destination: "/sheets?space=:slug&k=LEGACY" },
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
