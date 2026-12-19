import sys
src,dst=sys.argv[1],sys.argv[2]
w=open(src).read()
# 1) Embind function invoker without new Function (generic closure, same semantics)
a=w.index('let invokerFactory=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);var invokerFn=invokerFactory(...closureArgs);')
b=a+len('let invokerFactory=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);var invokerFn=invokerFactory(...closureArgs);')
generic='''var expectedArgCount=argCount-2;var invokerFn=function(...args){if(args.length!==expectedArgCount){throwBindingError(`function ${humanName} called with ${args.length} arguments, expected ${expectedArgCount}`)}var destructors=needsDestructorStack?[]:null;var thisWired;var wired=[cppTargetFunc];if(isClassMethodFunc){thisWired=instType.toWireType(destructors,this);wired.push(thisWired)}var argsWired=[];for(var i=0;i<expectedArgCount;++i){var aw=argTypes[i+2].toWireType(destructors,args[i]);argsWired.push(aw);wired.push(aw)}var rv=cppInvokerFunc(...wired);if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var p=i===1?thisWired:argsWired[i-2];if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(p)}}}if(returns){return retType.fromWireType(rv)}};'''
w=w[:a]+generic+w[b:]
# 2) Emval method caller without new Function
a=w.index('var captures={toValue:Emval.toValue};')
b=w.index('var functionName=`methodCaller<',a)
closure='''var invokerFunction=function(handle,methodName,destructorsRef,args){var vals=argFromPtr.map((f,i)=>f(args+i*GenericWireTypeSize));var r;switch(kind){case 0:r=Emval.toValue(handle)(...vals);break;case 2:r=new(Emval.toValue(handle))(...vals);break;case 3:r=vals.length?vals[vals.length-1]:undefined;break;case 1:r=Emval.toValue(handle)[getStringOrSymbol(methodName)](...vals);break}if(!retType.isVoid){return emval_returnValue(toReturnWire,destructorsRef,r)}};'''
w=w[:a]+closure+w[b:]
w=w.replace('var ENVIRONMENT_IS_NODE=globalThis.process?.versions?.node&&globalThis.process?.type!="renderer";','var ENVIRONMENT_IS_NODE=false;')
assert 'new Function(args1' in w  # createJsInvoker still defined but unused
open(dst,'w').write(w); print('patched')
