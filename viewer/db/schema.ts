import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const replies = sqliteTable("replies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  time: text("time").notNull(),
  question: integer("question", { mode: "boolean" }).notNull().default(false),
  sealed: text("sealed").notNull(),
});
