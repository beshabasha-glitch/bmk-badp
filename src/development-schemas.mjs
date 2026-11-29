const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const str={type:'string'};
const step=obj({id:str,kind:{type:'string',enum:['inspect','design','patch','test','preview']},description:str,dependsOn:{type:'array',items:str}});
export const developmentSchemas={
 plan:obj({plan:obj({goal:str,steps:{type:'array',items:step}})}),
 patch:obj({patches:{type:'array',items:obj({path:str,content:str})}})
};
developmentSchemas.repair=developmentSchemas.patch;
developmentSchemas.locale_theme=obj({enLight:str,enDark:str,arLight:str,arDark:str});
developmentSchemas.locale_language=obj({en:str,ar:str});
developmentSchemas.dashboard_patch=obj({patches:{type:'array',minItems:2,maxItems:2,items:obj({path:str,find:str,replace:str})}});
