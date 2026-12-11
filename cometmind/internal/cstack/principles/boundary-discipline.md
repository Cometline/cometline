# Boundary discipline

Do not cross a layer to make one change easier.

A handler does not reach into another handler's store. A component does not call a process it does not own. If the data has to cross a boundary, name the boundary and the value that crosses it. Do not import a lower layer to skip a missing function.
