#include "solver.h"

namespace {
constexpr int max_meetings = 64, max_slots = 84, max_rooms = 24,
              max_candidates = 16384;
constexpr int inf = 2147483647;
struct Score {
  int moved, preference;
};
struct Meeting {
  int first, count, duration;
  uint64_t resources;
};
struct Candidate {
  int start, room;
  Score cost;
};
int32_t input[max_meetings * 5 + max_candidates * 4], output[10 + max_meetings];
Meeting courses[max_meetings];
Candidate choices[max_candidates];
int n, limit, visited, checks, check_limit, reason, chosen[max_meetings],
    best_choice[max_meetings];
uint64_t resources[max_slots];
uint32_t rooms[max_slots];
Score best, root_bound;
bool cut, recorded_root;
bool preference_first;
int move_cap;

bool less(Score a, Score b) {
  if (preference_first)
    return a.preference < b.preference ||
           (a.preference == b.preference && a.moved < b.moved);
  return a.moved < b.moved ||
         (a.moved == b.moved && a.preference < b.preference);
}
Score add(Score a, Score b) {
  return {a.moved + b.moved, a.preference + b.preference};
}
bool fits(const Meeting &m, const Candidate &c) {
  const uint32_t room = uint32_t(1) << c.room;
  for (int t = c.start; t < c.start + m.duration; t++)
    if ((resources[t] & m.resources) || (rooms[t] & room))
      return false;
  return true;
}
bool can_check() {
  if (checks >= check_limit) {
    cut = true;
    reason = 2;
    return false;
  }
  checks++;
  return true;
}
// A candidate is installed only when all its bits are absent. XOR thus removes
// exactly the bits this meeting added even when other meetings share the time.
void toggle(const Meeting &m, const Candidate &c) {
  const uint32_t room = uint32_t(1) << c.room;
  for (int t = c.start; t < c.start + m.duration; t++) {
    resources[t] ^= m.resources;
    rooms[t] ^= room;
  }
}
void search(int assigned, Score cost) {
  if (visited >= limit) {
    cut = true;
    reason = 1;
    return;
  }
  visited++;
  if (!less(cost, best))
    return;
  if (assigned == n) {
    best = cost;
    for (int j = 0; j < n; j++)
      best_choice[j] = chosen[j];
    return;
  }
  int pick = -1, fewest = max_candidates + 1;
  Score bound = cost;
  int unavoidable_moves = cost.moved;
  for (int j = 0; j < n; j++) {
    if (chosen[j] >= 0)
      continue;
    const Meeting &m = courses[j];
    int count = 0, min_moved = 1;
    Score cheapest = {inf, inf};
    for (int k = m.first; k < m.first + m.count; k++) {
      if (!can_check())
        return;
      if (cost.moved + choices[k].cost.moved <= move_cap &&
          fits(m, choices[k])) {
        count++;
        if (choices[k].cost.moved < min_moved)
          min_moved = choices[k].cost.moved;
        if (less(choices[k].cost, cheapest))
          cheapest = choices[k].cost;
      }
    }
    if (count == 0)
      return;
    unavoidable_moves += min_moved;
    if (unavoidable_moves > move_cap)
      return;
    bound = add(bound, cheapest);
    if (count < fewest) {
      pick = j;
      fewest = count;
    }
  }
  if (assigned == 0) {
    root_bound = bound;
    recorded_root = true;
  }
  if (!less(bound, best))
    return;
  const Meeting &m = courses[pick];
  for (int k = m.first; k < m.first + m.count; k++) {
    if (!can_check())
      return;
    const Candidate &c = choices[k];
    if (cost.moved + c.cost.moved > move_cap || !fits(m, c))
      continue;
    chosen[pick] = k;
    toggle(m, c);
    search(assigned + 1, add(cost, c.cost));
    toggle(m, c);
    chosen[pick] = -1;
    // No unexplored alternative in this subtree can beat its admissible bound.
    if (!less(bound, best) || cut)
      return;
  }
}
} // namespace

extern "C" int32_t *sm_input() { return input; }
extern "C" int32_t *sm_output() { return output; }
static int32_t solve_mode(int32_t meetings, int32_t slots, int32_t room_count,
                          int32_t candidate_count, int32_t node_limit,
                          int32_t max_checks, int32_t cap, bool pref_first) {
  if (meetings < 0 || meetings > max_meetings || slots < 1 ||
      slots > max_slots || room_count < 1 || room_count > max_rooms ||
      candidate_count < 0 || candidate_count > max_candidates ||
      node_limit < 1 || node_limit > 2000000 || max_checks < 1 ||
      max_checks > 200000000 || cap < 0 || cap > max_meetings)
    return -1;
  preference_first = pref_first;
  move_cap = cap;
  n = meetings;
  limit = node_limit;
  visited = checks = reason = 0;
  check_limit = max_checks;
  cut = false;
  recorded_root = false;
  best = {inf, inf};
  root_bound = {0, 0};
  for (int t = 0; t < slots; t++) {
    rooms[t] = 0;
    resources[t] = 0;
  }
  int first = 0;
  for (int j = 0; j < n; j++) {
    const int32_t *m = input + 5 * j;
    if (m[0] != first || m[1] < 0 || m[1] > candidate_count - first ||
        m[4] < 1 || m[4] > 4)
      return -2;
    courses[j] = {first, m[1], m[4],
                  uint64_t(uint32_t(m[2])) | (uint64_t(uint32_t(m[3])) << 32)};
    first += m[1];
    chosen[j] = best_choice[j] = -1;
  }
  if (first != candidate_count)
    return -2;
  for (int j = 0; j < n; j++)
    for (int k = courses[j].first; k < courses[j].first + courses[j].count;
         k++) {
      const int32_t *c = input + 5 * n + 4 * k;
      if (c[0] < 0 || c[0] > slots - courses[j].duration || c[1] < 0 ||
          c[1] >= room_count || c[2] < 0 || c[2] > 1 || c[3] < 0 ||
          c[3] > 1000000)
        return -3;
      choices[k] = {c[0], c[1], {c[2], c[3]}};
    }
  search(0, {0, 0});
  const bool feasible = best.moved != inf;
  const bool proved =
      feasible &&
      (!cut || (recorded_root && !less(root_bound, best)) || n == 0);
  const int status = proved ? 1 : feasible ? 2 : cut ? 3 : 0;
  const Score lower = proved ? best : root_bound;
  output[0] = status;
  output[1] = visited;
  output[2] = feasible ? best.moved : -1;
  output[3] = feasible ? best.preference : -1;
  output[4] = lower.moved;
  output[5] = lower.preference;
  output[6] = root_bound.moved;
  output[7] = root_bound.preference;
  output[8] = checks;
  output[9] = proved ? 0 : reason;
  for (int j = 0; j < n; j++)
    output[10 + j] = best_choice[j];
  return status;
}

extern "C" int32_t sm_solve(int32_t meetings, int32_t slots, int32_t rooms,
                            int32_t candidates, int32_t nodes, int32_t checks) {
  return solve_mode(meetings, slots, rooms, candidates, nodes, checks,
                    max_meetings, false);
}
extern "C" int32_t sm_capped(int32_t meetings, int32_t slots, int32_t rooms,
                             int32_t candidates, int32_t nodes, int32_t checks,
                             int32_t cap) {
  return solve_mode(meetings, slots, rooms, candidates, nodes, checks, cap,
                    true);
}
