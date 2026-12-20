"""Successive shortest augmenting paths with Bellman–Ford on residual edges."""

from dataclasses import dataclass


@dataclass
class Edge:
    target: int
    reverse_index: int
    remaining: int
    cost: int


class FlowNetwork:
    def __init__(self, node_count: int) -> None:
        self.adjacency: list[list[Edge]] = [[] for _ in range(node_count)]

    def add_edge(self, source: int, target: int, capacity: int, cost: int) -> Edge:
        forward = Edge(target, len(self.adjacency[target]), capacity, cost)
        reverse = Edge(source, len(self.adjacency[source]), 0, -cost)
        self.adjacency[source].append(forward)
        self.adjacency[target].append(reverse)
        return forward

    def _shortest_paths(self, source: int) -> list[tuple[int, Edge] | None]:
        node_count = len(self.adjacency)
        distances: list[int | None] = [None] * node_count
        previous: list[tuple[int, Edge] | None] = [None] * node_count
        distances[source] = 0
        for _ in range(node_count - 1):
            improved = False
            for node, edges in enumerate(self.adjacency):
                distance = distances[node]
                if distance is None:
                    continue
                for edge in edges:
                    if edge.remaining == 0:
                        continue
                    candidate = distance + edge.cost
                    known = distances[edge.target]
                    if known is None or candidate < known:
                        distances[edge.target] = candidate
                        previous[edge.target] = (node, edge)
                        improved = True
            if not improved:
                break
        return previous

    def solve(self, source: int, sink: int) -> None:
        while True:
            previous = self._shortest_paths(source)
            if previous[sink] is None:
                return

            path = []
            node = sink
            while node != source:
                step = previous[node]
                assert step is not None
                node, edge = step
                path.append(edge)

            amount = min(edge.remaining for edge in path)
            for edge in path:
                edge.remaining -= amount
                self.adjacency[edge.target][edge.reverse_index].remaining += amount
