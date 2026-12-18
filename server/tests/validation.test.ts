import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "../src/middleware/error-handler.js";
import { validate } from "../src/middleware/validate.js";

/**
 * A tiny isolated app: proves the validation middleware + global error handler
 * work together, without depending on real business routes.
 */
function buildTestApp() {
  const testApp = express();
  testApp.use(express.json());

  const schema = z.object({
    name: z.string().min(2),
    age: z.coerce.number().int().positive(),
  });

  testApp.post(
    "/echo",
    validate({ body: schema }),
    (req, res) => {
      res.status(200).json({ success: true, data: req.body });
    },
  );

  testApp.use(errorHandler);

  return testApp;
}

const testApp = buildTestApp();

describe("validate middleware", () => {
  it("passes parsed and coerced data to the controller", async () => {
    const response = await request(testApp)
      .post("/echo")
      .send({ name: "Rahul", age: "32" })
      .expect(200);

    expect(response.body.data).toEqual({ name: "Rahul", age: 32 });
  });

  it("rejects invalid input with 422 and field details", async () => {
    const response = await request(testApp)
      .post("/echo")
      .send({ name: "R", age: "-5" })
      .expect(422);

    expect(response.body).toMatchObject({
      success: false,
      message: "Validation failed",
      error: { code: "VALIDATION_ERROR" },
    });

    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "name" }),
        expect.objectContaining({ path: "age" }),
      ]),
    );
  });
});
