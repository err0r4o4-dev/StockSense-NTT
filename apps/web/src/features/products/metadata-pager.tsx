import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";

const pageSize = 20;
// Go bounds() resets larger offsets to zero. Do not silently repeat page one.
const maximumOffset = 100_000;

export function MetadataPager({ name, offset, more, setOffset }: {
  name: string;
  offset: number;
  more: boolean;
  setOffset: (value: number) => void;
}) {
  const { t: tr } = useI18n();
  return <div className="metadata-pagination">
    <button type="button" className="secondary-button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - pageSize))}><Text value="Previous" />{" "}{tr(name)}</button>
    {more && offset < maximumOffset && <button type="button" className="secondary-button" onClick={() => setOffset(Math.min(maximumOffset, offset + pageSize))}><Text value="More" />{" "}{tr(name)}</button>}
    {offset > 0 && <button type="button" className="secondary-button" onClick={() => setOffset(0)}><Text value="First page" />{" "}{tr(name)}</button>}
    {offset >= maximumOffset && <p role="status"><Text value="The page limit has been reached. Return to the first page to continue browsing." /></p>}
  </div>;
}
