#include "../core/solver.h"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cstdio>

int main() {
  int32_t *const in = sm_input();
  // Two sessions require the same instructor. Each sees a zero-cost earlier
  // slot; whichever takes it leaves the other to use its more expensive slot.
  const int32_t data[] = {0, 2, 1, 0, 1, 2, 2, 1, 0, 1, 0, 0, 0,
                          0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 9};
  for (unsigned i = 0; i < sizeof(data) / sizeof(data[0]); i++)
    in[i] = data[i];
  assert(sm_solve(2, 2, 2, 4, 1000, 10000) == 1);
  const int32_t *out = sm_output();
  assert(out[2] == 0 && out[3] == 1 && out[10] == 1 && out[11] == 2);
  assert(sm_solve(2, 2, 2, 4, 3, 10000) == 2);
  assert(out[3] == 9 && out[5] == 0 && out[9] == 1);
  assert(sm_solve(2, 2, 2, 4, 10000, 1) == 3 && out[8] == 1 && out[9] == 2);
  in[0] = -1;
  assert(sm_solve(2, 2, 2, 4, 100, 200) == -2);
  in[0] = 0;
  in[10] = 3;
  assert(sm_solve(2, 2, 2, 4, 100, 200) == -3);
  assert(sm_solve(65, 2, 2, 4, 100, 200) == -1);
  // An empty lesson set is a valid zero-cost solution.
  assert(sm_solve(0, 1, 1, 0, 1, 1) == 1 && out[3] == 0);
  std::puts("Native search, limits, malformed ABI and empty case passed.");
}
