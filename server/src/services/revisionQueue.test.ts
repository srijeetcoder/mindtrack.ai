import {describe,expect,it} from "vitest"; import {revisionDueAt} from "./tutor.js";
describe("revision queue intervals",()=>{const d=new Date("2026-12-20T00:00:00Z");
 it("ACTIVE due immediately",()=>expect(revisionDueAt("ACTIVE",d,null)).toEqual(d));
 it("REINFORCING due after 1 day",()=>expect(revisionDueAt("REINFORCING",d,null).toISOString()).toBe("2026-12-21T00:00:00.000Z"));
 it("MASTERED spaced 7 days from mastery",()=>expect(revisionDueAt("MASTERED",d,new Date("2026-12-22T00:00:00Z")).toISOString()).toBe("2026-12-29T00:00:00.000Z"));});
