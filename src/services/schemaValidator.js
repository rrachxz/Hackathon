/**
 * schemaValidator.js - a deliberately tiny JSON Schema validator (no deps).
 *
 * Supports exactly the keywords used by contracts/*.schema.json: type, enum,
 * required, properties, additionalProperties, items, minItems, uniqueItems,
 * minimum, maximum, minLength, pattern and local $ref (#/$defs/...).
 *
 * It exists so the parser can validate LLM output and so tests can validate the
 * seeded dataset without pulling in ajv during a 24-hour hackathon.
 */

function resolveRef(ref, root) {
  if (!ref.startsWith('#/')) throw new Error(`Unsupported $ref: ${ref}`);
  return ref
    .slice(2)
    .split('/')
    .reduce((node, key) => node?.[key], root);
}

export function validate(schema, data, rootSchema = schema, path = '$') {
  const errors = [];
  if (schema === true || schema === undefined) return errors;

  if (schema.$ref) {
    return validate(resolveRef(schema.$ref, rootSchema), data, rootSchema, path);
  }

  // type -------------------------------------------------------------------
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual =
      data === null ? 'null' : Array.isArray(data) ? 'array' : Number.isInteger(data) && types.includes('integer') ? 'integer' : typeof data;
    const matches = types.some((t) => {
      if (t === actual) return true;
      if (t === 'number' && actual === 'integer') return true;
      return false;
    });
    if (!matches) {
      errors.push(`${path}: expected ${types.join('|')}, got ${actual}`);
      return errors; // further keyword checks are meaningless
    }
  }

  // enum -------------------------------------------------------------------
  if (Array.isArray(schema.enum) && !schema.enum.includes(data)) {
    errors.push(`${path}: value ${JSON.stringify(data)} not in enum [${schema.enum.join(', ')}]`);
  }

  // numbers ----------------------------------------------------------------
  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) {
      errors.push(`${path}: ${data} below minimum ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && data > schema.maximum) {
      errors.push(`${path}: ${data} above maximum ${schema.maximum}`);
    }
  }

  // strings ----------------------------------------------------------------
  if (typeof data === 'string') {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      errors.push(`${path}: string shorter than ${schema.minLength}`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(data)) {
      errors.push(`${path}: string does not match /${schema.pattern}/`);
    }
  }

  // arrays -----------------------------------------------------------------
  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push(`${path}: expected at least ${schema.minItems} items`);
    }
    if (schema.uniqueItems) {
      const seen = new Set();
      for (const item of data) {
        const key = JSON.stringify(item);
        if (seen.has(key)) errors.push(`${path}: duplicate item ${key}`);
        seen.add(key);
      }
    }
    if (schema.items) {
      data.forEach((item, i) => errors.push(...validate(schema.items, item, rootSchema, `${path}[${i}]`)));
    }
  }

  // objects ----------------------------------------------------------------
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    for (const key of schema.required ?? []) {
      if (!(key in data)) errors.push(`${path}: missing required property "${key}"`);
    }
    const props = schema.properties ?? {};
    for (const [key, value] of Object.entries(data)) {
      if (props[key]) {
        errors.push(...validate(props[key], value, rootSchema, `${path}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: unexpected property "${key}"`);
      }
    }
  }

  return errors;
}

/** Convenience: throw with a readable message when a record is invalid. */
export function assertValid(schema, data, label = 'record') {
  const errors = validate(schema, data);
  if (errors.length) {
    throw new Error(`${label} failed schema validation:\n  - ${errors.join('\n  - ')}`);
  }
}

export default validate;
