// The API ranks exact matches before partial matches across every result type.
// Include people in ambiguity checks, but only select locations with a map binding.
export function automaticSelection(data) {
  const exact = data.results.filter(item => item.exact_match);
  const completeExactGroup = data.results.length > 1 || !data.next_page;
  const item = data.count === 1 ? data.results[0]
    : completeExactGroup && exact.length === 1 ? exact[0] : null;
  return item && item.type !== 'person' && item.map_available !== false ? item : null;
}
