---
title: "2-bit QAT of Inkling"
description: "Draft template. Flip draft to false when ready to publish."
pubDate: 2026-12-20
tags: ["QAT"]
draft: true
---

Standard Markdown with KaTeX math support:

$$
W_q = \text{round}(W / s) \cdot s
$$

```python
def quantize_int2(w, scale):
    return (w / scale).round().clamp(-2, 1) * scale
```
