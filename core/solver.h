#ifndef SLOTMOSAIC_SOLVER_H
#define SLOTMOSAIC_SOLVER_H
#include <stdint.h>

// Single-instance, synchronous ABI. Each browser Worker owns a separate
// instance. Input begins with M meeting records [first candidate, count,
// resource low 32, resource high 32, duration]. Then C candidates [absolute
// start, room, move, cost]. Output is [status, nodes, best moves, best
// preference, lower moves, lower preference, root moves, root preference,
// placement checks, limit reason] followed by M chosen candidate indices. Limit
// reason: 0 none, 1 nodes, 2 checks. Status: 0=infeasible, 1=optimal,
// 2=feasible with search limit, 3=unknown limit.
extern "C" {
int32_t *sm_input();
int32_t *sm_output();
int32_t sm_solve(int32_t meetings, int32_t slots, int32_t rooms,
                 int32_t candidates, int32_t node_limit, int32_t check_limit);
// Minimize preference first, breaking ties by moves, subject to max_moves.
int32_t sm_capped(int32_t meetings, int32_t slots, int32_t rooms,
                  int32_t candidates, int32_t node_limit, int32_t check_limit,
                  int32_t max_moves);
}
#endif
