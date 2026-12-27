from functools import partial

from langgraph.graph import END, StateGraph

from app.graph import nodes
from app.graph.state import ChatState


def build_graph(llm=None):
    if llm is None:
        from app.llm.registry import get_llm, pick_model
        llm = get_llm(pick_model(needs_vision=False))

    g = StateGraph(ChatState)
    g.add_node("parse_config", nodes.parse_config)
    g.add_node("draft", partial(nodes.draft_node, llm=llm))
    g.add_node("critique", nodes.critique_node)
    g.add_node("refine", partial(nodes.refine_node, llm=llm))
    g.set_entry_point("parse_config")
    g.add_edge("parse_config", "draft")
    g.add_edge("draft", "critique")
    g.add_conditional_edges("critique", nodes.should_refine,
                            {"refine": "refine", "done": END})
    g.add_edge("refine", "critique")
    return g.compile()
