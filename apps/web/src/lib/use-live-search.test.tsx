import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useLiveSearch } from "./use-live-search";

afterEach(() => { cleanup(); vi.useRealTimers(); });
function Search({ onApply }: { onApply: (value: string) => void }) {
  const [value, setValue] = useState("");
  const live = useLiveSearch(() => onApply(value));
  return <form onSubmit={(event) => { event.preventDefault(); live.apply(); }}>
    <input aria-label="Search" value={value} {...live.inputProps} onChange={(event) => { setValue(event.target.value); live.schedule(); }} />
    <button type="button" onClick={() => { live.cancel(); setValue(""); }}>Clear</button>
  </form>;
}

it("waits exactly 350 ms after the latest edit and reads the latest rendered callback", async () => {
  vi.useFakeTimers();
  const first = vi.fn(), latest = vi.fn();
  const view = render(<Search onApply={first} />);
  const input = screen.getByLabelText("Search");
  fireEvent.change(input, { target: { value: "old" } });
  await act(() => vi.advanceTimersByTimeAsync(200));
  fireEvent.change(input, { target: { value: "ใหม่_%" } });
  view.rerender(<Search onApply={latest} />);
  await act(() => vi.advanceTimersByTimeAsync(349));
  expect(first).not.toHaveBeenCalled(); expect(latest).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(latest).toHaveBeenCalledExactlyOnceWith("ใหม่_%");
});

it("flushes Enter immediately and cancels pending work on clear and unmount", async () => {
  vi.useFakeTimers();
  const onApply = vi.fn();
  const view = render(<Search onApply={onApply} />);
  const input = screen.getByLabelText("Search");
  fireEvent.change(input, { target: { value: "now" } });
  fireEvent.submit(input.closest("form")!);
  expect(onApply).toHaveBeenCalledExactlyOnceWith("now");
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(onApply).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: "clear" } });
  fireEvent.click(screen.getByText("Clear"));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(onApply).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: "unmounted" } });
  view.unmount();
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("suppresses unfinished IME searches and Enter until composition completes", async () => {
  vi.useFakeTimers();
  const onApply = vi.fn();
  render(<Search onApply={onApply} />);
  const input = screen.getByLabelText("Search");
  fireEvent.change(input, { target: { value: "queued" } });
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "ข้า" } });
  expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(false);
  fireEvent.submit(input.closest("form")!);
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "ข้าว" } });
  fireEvent.compositionEnd(input);
  await act(() => vi.advanceTimersByTimeAsync(350));
  expect(onApply).toHaveBeenCalledExactlyOnceWith("ข้าว");
});
