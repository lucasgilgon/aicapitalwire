/**
 * Emits one JSON-LD block. The payload is built on the server from our own
 * content, so the only escaping needed is for `<` inside the JSON string,
 * which would otherwise close the script tag early.
 */
export default function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
