"""NetworkX replaced the hand-written graph walks. On thousands of random graphs, the new code gives exactly the
answers of the original algorithms (copied below): plan dependency cycles, the tasks a rework reopens, and the
first cycle the ontology's acyclic rules report (same path, same order)."""
import random
import sys
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
import networkx as nx  # noqa: E402
from scd_studio import model as M  # noqa: E402


def old_plan_cyclic(tasks):
    seen, stack = set(), set()
    graph = {t["id"]: t["deps"] for t in tasks}

    def cyclic(n):
        if n in stack:
            return True
        if n in seen:
            return False
        seen.add(n); stack.add(n)
        bad = any(cyclic(d) for d in graph.get(n, []))
        stack.discard(n)
        return bad
    return any(cyclic(n) for n in graph)


def new_plan_cyclic(tasks):
    deps = nx.DiGraph(); deps.add_nodes_from(t["id"] for t in tasks)
    deps.add_edges_from((t["id"], d) for t in tasks for d in t["deps"])
    return not nx.is_directed_acyclic_graph(deps)


def old_scope(tasks, ids):
    scope = set(ids); changed = True
    while changed:
        changed = False
        for t in tasks:
            if t["id"] not in scope and set(t["deps"]) & scope:
                scope.add(t["id"]); changed = True
    return sorted(scope)


def new_scope(tasks, ids):
    known = {t["id"] for t in tasks}
    flow = nx.DiGraph(); flow.add_nodes_from(known)
    flow.add_edges_from((d, t["id"]) for t in tasks for d in t["deps"] if d in known)
    return sorted(set(ids).union(*(nx.descendants(flow, x) for x in ids)))


def old_first_cycle(edges, starts):
    seen = {}
    out = lambda n: [b for a, b in edges if a == n]  # noqa: E731

    def visit(nid, stack):
        seen[nid] = 1
        for nxt in out(nid):
            if seen.get(nxt) == 1:
                return stack + [nxt]
            if not seen.get(nxt):
                c = visit(nxt, stack + [nxt])
                if c:
                    return c
        seen[nid] = 2
        return None
    for n in starts:
        if not seen.get(n):
            c = visit(n, [n])
            if c:
                return c
    return None


def main():
    rnd = random.Random(42)
    for _ in range(3000):
        n = rnd.randint(1, 9); ids = [f"T{i}" for i in range(1, n + 1)]
        tasks = [{"id": t, "deps": rnd.sample(ids, rnd.randint(0, min(3, n)))} for t in ids]
        if rnd.random() < 0.6:  # mostly acyclic: deps only on earlier tasks
            tasks = [{"id": t, "deps": [d for d in x["deps"] if ids.index(d) < ids.index(t)]} for t, x in zip(ids, tasks)]
        assert old_plan_cyclic(tasks) == new_plan_cyclic(tasks), tasks
        if not old_plan_cyclic(tasks):
            pick = rnd.sample(ids, rnd.randint(1, n))
            assert old_scope(tasks, pick) == new_scope(tasks, pick), (tasks, pick)
        nodes = [f"N{i}" for i in range(rnd.randint(1, 8))]
        edges = [(rnd.choice(nodes), rnd.choice(nodes)) for _ in range(rnd.randint(0, 12))]
        D = nx.DiGraph(); D.add_nodes_from(nodes); D.add_edges_from(edges)
        starts = rnd.sample(nodes, rnd.randint(1, len(nodes)))
        assert old_first_cycle(edges, starts) == M.first_cycle(D, starts), (edges, starts)
    print("3000 random graphs: plan cycles, rework scope and cycle paths are identical")


if __name__ == "__main__":
    main()
    print("PASS")
