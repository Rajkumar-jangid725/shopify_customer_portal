import prisma from "../db.server";

/**
 * Multi-Tenant Context-Aware Database Access
 * Wraps Prisma operations to ensure strict store-scoping (`shop`).
 */
export function getTenantDb(shop: string) {
  return prisma.$extends({
    query: {
      portalConfig: {
        async findMany({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async findFirst({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async count({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async updateMany({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async deleteMany({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
      },
      customPage: {
        async findMany({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async findFirst({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async count({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async create({ args, query }) {
          args.data = { ...args.data, shop };
          return query(args);
        },
        async updateMany({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
        async deleteMany({ args, query }) {
          args.where = { ...args.where, shop };
          return query(args);
        },
      },
    },
  });
}

export default prisma;
