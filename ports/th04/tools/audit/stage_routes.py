"""Pinned regression inputs for the later retail stages."""
from capture_stage import digest, replay

# Index by one-based stage. Only the original keyboard prefix is retained.
PREFIX = {2: 1800, 3: 1600, 4: 1900, 5: 1200, 6: 1400, 7: 1600}


def route(path, stage):
    expected = ('966db1ee072727dfd0bee3a4b0cb99c5d216ffaed64095b107d943c85eee9f36'
                if stage == 7 else 'c5020ddcc8ce71a4effb3113dd3e249af098e5e715e9388645798b99af20e9ba')
    if digest(path) != expected:
        raise ValueError('Wrong source replay for this regression route')
    settings, keys = replay(path, stage-1)
    settings.update(lives=6, bombs=6, power=128)
    # Keep the recorded movement in the opening, then allow the guide to steer.
    keys = [32 | (key & 79) for key in keys[:PREFIX[stage]]]
    keys += [0]*(34000-len(keys))
    return settings, keys
