import { TOML } from 'bun';
import { isDeepStrictEqual } from 'node:util';
import { getStaticTOMLValue, parseTOML, type AST } from 'toml-eslint-parser';

/** Edit only the values managed by AQG. Never replace a malformed or ambiguous document. */
export function updateServerTable(text: string, name: string, settings: object) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const root = parseTOML(text).body[0];
  const table = findTable(root, ['mcp_servers', name]);
  const fields = new Map(Object.entries(settings));
  let result = text;
  if (table?.type === 'TOMLTable') {
    result = replaceValues(text, table.body, fields);
    result = addTableFields(result, table, fields, newline);
  } else if (table) {
    result = replaceValues(text, table.body, fields);
    result = addInlineFields(result, table, fields);
  } else {
    const parent = findTable(root, ['mcp_servers']);
    const updated = updateDottedServer(text, root, parent, name, fields, newline);
    if (updated !== undefined) result = updated;
    else if (parent?.type === 'TOMLInlineTable') {
      const pairs = [...fields].map(([key, value]) => key + ' = ' + JSON.stringify(value));
      result = insertInline(text, parent, name + ' = { ' + pairs.join(', ') + ' }');
    } else {
      const separator = text.length && !text.endsWith('\n') ? newline : '';
      result +=
        separator +
        '[mcp_servers.' +
        name +
        ']' +
        newline +
        TOML.stringify(settings).replaceAll('\n', newline);
    }
  }
  parseTOML(result);
  return result;
}

type Table = AST.TOMLTable | AST.TOMLInlineTable;

function findTable(parent: AST.TOMLTopLevelTable | Table, path: string[]): Table | undefined {
  for (const entry of parent.body) {
    const key = entry.type === 'TOMLTable' ? entry.resolvedKey : getStaticTOMLValue(entry.key);
    if (!key.every((name, i) => name === path[i])) continue;
    const value = entry.type === 'TOMLTable' ? entry : entry.value;
    if (value.type !== 'TOMLTable' && value.type !== 'TOMLInlineTable') continue;
    if (key.length === path.length) return value;
    const nested = findTable(value, path.slice(key.length));
    if (nested) return nested;
  }
  return undefined;
}

function insertInline(text: string, table: AST.TOMLInlineTable, body: string) {
  const pos = table.range[0] + 1;
  return text.slice(0, pos) + ' ' + body + (table.body.length ? ', ' : ' ') + text.slice(pos);
}

function addInlineFields<T>(text: string, table: AST.TOMLInlineTable, fields: Map<string, T>) {
  if (!fields.size) return text;
  const pairs = [...fields].map(([key, value]) => key + ' = ' + JSON.stringify(value));
  return insertInline(text, table, pairs.join(', '));
}

function replaceValues<T>(
  text: string,
  entries: AST.TOMLKeyValue[],
  fields: Map<string, T>,
  depth = 0,
) {
  let result = text;
  for (const entry of entries.toReversed()) {
    const key = entry.key.keys[depth];
    if (!key || entry.key.keys.length !== depth + 1) continue;
    const id = key.type === 'TOMLBare' ? key.name : key.value;
    if (!fields.has(id)) continue;
    const value = fields.get(id);
    fields.delete(id);
    if (isDeepStrictEqual(getStaticTOMLValue(entry.value), value)) continue;
    const [start, end] = entry.value.range;
    result = result.slice(0, start) + JSON.stringify(value) + result.slice(end);
  }
  return result;
}

function addTableFields<T>(
  result: string,
  table: AST.TOMLTable,
  fields: Map<string, T>,
  newline: string,
) {
  if (!fields.size) return result;
  const end = result.indexOf('\n', table.key.range[1]);
  const split = end === -1 ? result.length : end;
  return (
    result.slice(0, split).trimEnd() +
    newline +
    TOML.stringify(Object.fromEntries(fields)).trimEnd().replaceAll('\n', newline) +
    newline +
    result.slice(split + 1)
  );
}

function updateDottedServer<T>(
  text: string,
  root: AST.TOMLTopLevelTable,
  parent: Table | undefined,
  name: string,
  fields: Map<string, T>,
  newline: string,
) {
  const owner = parent ?? root;
  const prefix = parent ? [name] : ['mcp_servers', name];
  const dotted = [...owner.body]
    .filter((entry): entry is AST.TOMLKeyValue => entry.type === 'TOMLKeyValue')
    .filter((entry) => {
      const key = getStaticTOMLValue(entry.key);
      return key.length > prefix.length && prefix.every((part, i) => key[i] === part);
    });
  if (!dotted.length) return undefined;
  const result = replaceValues(text, dotted, fields, prefix.length);
  const pairs = [...fields].map(
    ([key, value]) => [...prefix, key].join('.') + ' = ' + JSON.stringify(value),
  );
  const first = dotted[0];
  if (first && pairs.length) {
    const separator = owner.type === 'TOMLInlineTable' ? ', ' : newline;
    const pos = first.range[0];
    return result.slice(0, pos) + pairs.join(separator) + separator + result.slice(pos);
  }
  return result;
}
