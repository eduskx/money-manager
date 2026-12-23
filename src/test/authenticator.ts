// A passkey device in software, for the integration tests: makes real
// signatures, so the real verification runs.

import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const b64 = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** Just enough CBOR: small ints, byte strings, text and maps. */
function cbor(value: number | string | Buffer | Map<number | string, unknown>): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const parts = [...value].flatMap(([k, v]) => [cbor(k), cbor(v as string)]);
  return Buffer.concat([head(5, value.size), ...parts]);
}

type Site = { origin: string; rpID: string };
type AnswerOptions = { site?: Site; userVerified?: boolean };

export class TestAuthenticator {
  private readonly keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  readonly id = randomBytes(32);

  constructor(private readonly site: Site) {}

  private clientData(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  private authData(rpID: string, flags: number, rest = Buffer.alloc(0)) {
    const counter = Buffer.alloc(4);
    return Buffer.concat([createHash("sha256").update(rpID).digest(), Buffer.from([flags]), counter, rest]);
  }

  register(challenge: string, { site = this.site, userVerified = true }: AnswerOptions = {}) {
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    const publicKey = cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x!, "base64url")],
        [-3, Buffer.from(jwk.y!, "base64url")],
      ]),
    );
    const length = Buffer.from([0, this.id.length]);
    const attested = Buffer.concat([Buffer.alloc(16), length, this.id, publicKey]);
    const authData = this.authData(site.rpID, 0x41 | (userVerified ? 4 : 0), attested);
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64(this.clientData("webauthn.create", challenge, site.origin)),
        attestationObject: b64(
          cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]])),
        ),
        transports: ["internal"],
      },
    };
  }

  signIn(challenge: string, { site = this.site, userVerified = true }: AnswerOptions = {}) {
    const clientData = this.clientData("webauthn.get", challenge, site.origin);
    const authData = this.authData(site.rpID, 1 | (userVerified ? 4 : 0));
    const signed = Buffer.concat([authData, createHash("sha256").update(clientData).digest()]);
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64(clientData),
        authenticatorData: b64(authData),
        signature: b64(sign("sha256", signed, this.keys.privateKey)),
      },
    };
  }
}
