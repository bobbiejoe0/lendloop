import { internalMutation } from "./_generated/server";
import type { Category, Condition } from "./lib/domain";

/**
 * Demo data for local development: `npx convex run seed:demo`.
 * Internal only, so it can never be triggered from the browser. Safe to run twice.
 */
const DEMO_TOOLS: { name: string; category: Category; condition: Condition; description: string }[] = [
  { name: "Cordless drill", category: "power_tools", condition: "good", description: "18V drill with two batteries and a bit set." },
  { name: "Hedge trimmer", category: "garden", condition: "fair", description: "Electric trimmer, 10 m extension lead included." },
  { name: "Stand mixer", category: "kitchen", condition: "new", description: "Five litre bowl, dough hook and whisk." },
  { name: "Four person tent", category: "camping", condition: "good", description: "Pops up in ten minutes. Pegs and footprint included." },
  { name: "Extension ladder", category: "ladders", condition: "worn", description: "Reaches about 6 m. Sturdy but scuffed." },
  { name: "Carpet cleaner", category: "cleaning", condition: "good", description: "Upright deep cleaner with upholstery tool." },
];

export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const token = "seed|demo-neighbour";
    let owner = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", token))
      .unique();
    if (!owner) {
      const id = await ctx.db.insert("users", {
        tokenIdentifier: token,
        name: "Sam (demo neighbour)",
        role: "user",
        isTrustedLender: true,
      });
      owner = (await ctx.db.get("users", id))!;
    }

    const existing = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", owner._id))
      .take(100);
    const names = new Set(existing.map((tool) => tool.name));
    let created = 0;
    for (const tool of DEMO_TOOLS) {
      if (names.has(tool.name)) continue;
      await ctx.db.insert("tools", { ...tool, ownerId: owner._id, status: "listed" });
      created++;
    }
    return { created };
  },
});
